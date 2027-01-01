import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Miniflare } from "miniflare";
import { handleMcpRoute } from "../src/mcp.js";

const stateDir = mkdtempSync(join(tmpdir(), "vocab-mcp-write-"));
const miniflare = new Miniflare({
  modules: true,
  script: 'export default { fetch() { return new Response("ok"); } }',
  compatibilityDate: "2024-11-01",
  d1Databases: ["DB"],
  d1Persist: stateDir,
});

async function pkceChallenge(verifier) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return Buffer.from(digest).toString("base64url");
}

async function rpc(env, accessToken, path, id, method, params = {}, authenticated = path === "/mcp-write") {
  const request = new Request("http://127.0.0.1" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(authenticated ? { Authorization: "Bearer " + accessToken } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const response = await handleMcpRoute(request, env);
  return { status: response.status, headers: response.headers, body: await response.json() };
}

function toolResult(message) {
  message = message.body || message;
  assert.ok(message.result, JSON.stringify(message));
  assert.equal(message.result.isError, false, JSON.stringify(message));
  return message.result.structuredContent;
}

function normalizeMigrationSql(sql) {
  const triggers = [];
  const withoutComments = sql.replace(/^\s*--.*$/gm, "");
  const protectedSql = withoutComments.replace(/CREATE\s+TRIGGER[\s\S]*?END\s*;/gi, (trigger) => {
    const marker = `__TRIGGER_${triggers.length}__`;
    triggers.push(trigger.replace(/;\s*$/, "").replace(/\s+/g, " "));
    return `${marker};`;
  });
  return protectedSql
    .split(";")
    .map((statement) => statement.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .map((statement) => statement.replace(/__TRIGGER_(\d+)__/g, (_match, index) => triggers[Number(index)]))
    .map((statement) => statement + ";")
    .join("\n");
}

try {
  const db = await miniflare.getD1Database("DB");
  const migrationDir = new URL("../migrations/", import.meta.url);
  for (const filename of readdirSync(migrationDir).filter((name) => name.endsWith(".sql")).sort()) {
    const sql = readFileSync(new URL(filename, migrationDir), "utf8");
    await db.exec(normalizeMigrationSql(sql));
  }

  await db.prepare("INSERT OR IGNORE INTO words (id, spelling) VALUES (?, ?)").bind("charge", "charge").run();
  await db.prepare("INSERT OR IGNORE INTO words (id, spelling) VALUES (?, ?)").bind("credit", "credit").run();
  const entryMigration = readFileSync(new URL("0021_expand_charge_credit.sql", migrationDir), "utf8");
  await db.exec(normalizeMigrationSql(entryMigration));

  const chargeNounSenses = await db
    .prepare("SELECT meaning FROM senses WHERE word_id = 'charge' AND pos = '名' ORDER BY sort_order")
    .all();
  assert.deepEqual(
    chargeNounSenses.results.map((sense) => sense.meaning),
    ["責任", "料金", "告発", "電荷"]
  );
  const creditedPhrase = await db
    .prepare("SELECT translation FROM examples WHERE word_id = 'credit' AND sentence = 'be credited with A'")
    .first();
  assert.equal(creditedPhrase.translation, "Aをもたらしたと評価される");

  const env = {
    DB: db,
    VOCAB_MCP_API_KEY: "integration-api-key",
    VOCAB_MCP_SESSION_SECRET: "integration-session-secret-that-is-long-and-random",
    MCP_ALLOW_ANONYMOUS_WRITES: "false",
  };
  // Even a stale dashboard flag must never bypass OAuth.
  const legacyFlagEnv = { ...env, MCP_ALLOW_ANONYMOUS_WRITES: "true" };

  const protectedMetadata = await handleMcpRoute(
    new Request("http://127.0.0.1/.well-known/oauth-protected-resource/mcp-write"),
    env
  );
  assert.equal(protectedMetadata.status, 200);
  assert.deepEqual((await protectedMetadata.json()).scopes_supported, ["vocab:read", "vocab:write"]);

  const combinedMetadata = await handleMcpRoute(
    new Request("http://127.0.0.1/.well-known/oauth-protected-resource/mcp"),
    env
  );
  assert.equal(combinedMetadata.status, 200);
  assert.equal((await combinedMetadata.json()).resource, "http://127.0.0.1/mcp");

  const authorizationMetadata = await handleMcpRoute(
    new Request("http://127.0.0.1/.well-known/oauth-authorization-server"),
    env
  );
  assert.equal(authorizationMetadata.status, 200);
  assert.equal((await authorizationMetadata.json()).code_challenge_methods_supported[0], "S256");

  const redirectUri = "https://chatgpt.com/connector/oauth/integration";
  const registration = await handleMcpRoute(
    new Request("http://127.0.0.1/oauth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ redirect_uris: [redirectUri], token_endpoint_auth_method: "none" }),
    }),
    env
  );
  assert.equal(registration.status, 201);
  const { client_id: clientId } = await registration.json();
  assert.ok(clientId);

  const verifier = "integration-pkce-verifier-0123456789abcdefghijklmnopqrstuvwxyz";
  const challenge = await pkceChallenge(verifier);
  const authorizationParams = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope: "vocab:read vocab:write",
    state: "integration-state",
  });
  const authorizationPage = await handleMcpRoute(
    new Request("http://127.0.0.1/oauth/authorize?" + authorizationParams),
    env
  );
  assert.equal(authorizationPage.status, 200);
  const authorizationHtml = await authorizationPage.text();
  assert.match(authorizationHtml, /Vocab MCP APIキー/);
  assert.doesNotMatch(authorizationHtml, /action="\/oauth\/authorize"/);
  assert.match(
    authorizationPage.headers.get("Content-Security-Policy"),
    /form-action 'self' https:\/\/chatgpt\.com/
  );

  const csrfToken = (document) => document.match(/name="csrf_token" value="([^"]+)"/)[1];
  const browserCookie = authorizationPage.headers.get("Set-Cookie").split(";")[0];
  const browserHeaders = { "Content-Type": "application/x-www-form-urlencoded", Origin: "http://127.0.0.1", Cookie: browserCookie };
  const wrongKey = await handleMcpRoute(
    new Request("http://127.0.0.1/oauth/authorize", {
      method: "POST",
      headers: browserHeaders,
      body: new URLSearchParams({ ...Object.fromEntries(authorizationParams), csrf_token: csrfToken(authorizationHtml), api_key: "wrong" }),
    }),
    env
  );
  assert.equal(wrongKey.status, 401);
  const retryCsrfToken = csrfToken(await wrongKey.text());

  const authorization = await handleMcpRoute(
    new Request("http://127.0.0.1/oauth/authorize?" + authorizationParams, {
      method: "POST",
      headers: browserHeaders,
      body: new URLSearchParams({ csrf_token: retryCsrfToken, api_key: env.VOCAB_MCP_API_KEY }),
    }),
    env
  );
  assert.equal(authorization.status, 302);
  const authorizationRedirect = new URL(authorization.headers.get("Location"));
  assert.equal(authorizationRedirect.searchParams.get("state"), "integration-state");
  const code = authorizationRedirect.searchParams.get("code");
  assert.ok(code);

  const invalidVerifier = await handleMcpRoute(
    new Request("http://127.0.0.1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: "wrong-verifier-that-is-long-enough-012345678901234567890",
      }),
    }),
    env
  );
  assert.equal(invalidVerifier.status, 400);
  assert.equal((await invalidVerifier.json()).error, "invalid_grant");

  const tokenResponse = await handleMcpRoute(
    new Request("http://127.0.0.1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
    }),
    env
  );
  assert.equal(tokenResponse.status, 200);
  const tokenDocument = await tokenResponse.json();
  assert.equal(tokenDocument.expires_in, 43200);
  const accessToken = tokenDocument.access_token;
  assert.ok(accessToken);
  const tokenClaims = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString());
  assert.equal(tokenClaims.exp - tokenClaims.iat, 43200);
  const originalNow = Date.now;
  try {
    Date.now = () => (tokenClaims.iat + 43199) * 1000;
    const beforeExpiry = await rpc(env, accessToken, "/mcp-write", 901, "tools/call", {
      name: "list_notebooks", arguments: {},
    });
    assert.equal(beforeExpiry.status, 200);
    Date.now = () => tokenClaims.exp * 1000;
    const atExpiry = await rpc(env, accessToken, "/mcp-write", 902, "tools/call", {
      name: "list_notebooks", arguments: {},
    });
    assert.equal(atExpiry.status, 401);
    assert.equal(atExpiry.body.error, "invalid_token");
  } finally {
    Date.now = originalNow;
  }

  const replay = await handleMcpRoute(
    new Request("http://127.0.0.1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
    }),
    env
  );
  assert.equal(replay.status, 400);

  const combinedTools = await rpc(legacyFlagEnv, accessToken, "/mcp", 1, "tools/list");
  assert.equal(combinedTools.status, 200);
  assert.equal(combinedTools.body.result.tools.length, 104);
  for (const name of ["preview_crossover_idiom_reorganization","vocab.preview_crossover_idiom_reorganization"]) {
    const tool=combinedTools.body.result.tools.find(t=>t.name===name);
    assert.ok(tool?.annotations.readOnlyHint);
    assert.deepEqual(tool.securitySchemes,[{type:"oauth2",scopes:["vocab:read"]}]);
  }
  for(const name of ["apply_crossover_idiom_reorganization","rollback_crossover_idiom_reorganization"]) {
    const tool=combinedTools.body.result.tools.find(t=>t.name===name);
    assert.equal(tool?.annotations.readOnlyHint,false);
    assert.deepEqual(tool.securitySchemes,[{type:"oauth2",scopes:["vocab:read","vocab:write"]}]);
  }
  for (const name of ["get_crossover_idiom_selection_draft", "vocab.get_crossover_idiom_selection_draft"]) {
    const tool = combinedTools.body.result.tools.find(t => t.name === name);
    assert.ok(tool, "new draft read tool and alias are present");
    assert.deepEqual(tool.securitySchemes, [{type:"oauth2",scopes:["vocab:read"]}]);
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.annotations.destructiveHint, false);
  }
  assert.equal(
    combinedTools.body.result.tools.find((tool) => tool.name === "list_notebooks").securitySchemes[0].type,
    "noauth"
  );
  assert.equal(
    combinedTools.body.result.tools.find((tool) => tool.name === "update_word").securitySchemes[0].type,
    "oauth2"
  );
  assert.ok(combinedTools.body.result.tools.some((tool) => tool.name === "vocab.create_notebook"));
  assert.ok(combinedTools.body.result.tools.some((tool) => tool.name === "create_label"));
  assert.ok(combinedTools.body.result.tools.some((tool) => tool.name === "update_label"));
  assert.ok(combinedTools.body.result.tools.some((tool) => tool.name === "create_group"));
  assert.ok(combinedTools.body.result.tools.some((tool) => tool.name === "reorder_groups"));
  assert.ok(combinedTools.body.result.tools.some((tool) => tool.name === "update_group"));
  assert.ok(
    combinedTools.body.result.tools.some(
      (tool) => tool.name === "delete_chapter" && tool.annotations.destructiveHint
    )
  );
  assert.ok(
    combinedTools.body.result.tools.some(
      (tool) => tool.name === "delete_group" && tool.annotations.destructiveHint
    )
  );
  assert.ok(
    combinedTools.body.result.tools.some(
      (tool) => tool.name === "remove_words_from_notebook" && tool.annotations.destructiveHint
    )
  );

  const anonymousRead = await rpc(
    legacyFlagEnv,
    accessToken,
    "/mcp",
    33,
    "tools/call",
    { name: "list_notebooks", arguments: {} },
    false
  );
  assert.equal(anonymousRead.status, 200);
  assert.equal(anonymousRead.body.result.isError, false);

  const combinedAnonymousWrite = await rpc(
    legacyFlagEnv,
    accessToken,
    "/mcp",
    34,
    "tools/call",
    { name: "create_notebook", arguments: { name: "Anonymous combined write" } },
    false
  );
  assert.equal(combinedAnonymousWrite.status, 401);
  assert.equal(combinedAnonymousWrite.body.error, "invalid_token");
  // The same operation works with a valid OAuth token, including on /mcp.
  const secondListId = toolResult(await rpc(legacyFlagEnv, accessToken, "/mcp", 341, "tools/call", {
    name: "vocab.create_notebook", arguments: { name: "Authenticated combined write" },
  }, true)).notebook.id;

  const anonymousWriteTools = await rpc(
    legacyFlagEnv,
    accessToken,
    "/mcp-write",
    35,
    "tools/list",
    {},
    false
  );
  assert.equal(anonymousWriteTools.status, 200);
  assert.equal(anonymousWriteTools.body.result.tools.length, 104);
  assert.ok(anonymousWriteTools.body.result.tools.every((tool) => tool.securitySchemes[0].type === "oauth2"));

  const anonymousWriteEndpoint = await rpc(
    legacyFlagEnv,
    accessToken,
    "/mcp-write",
    36,
    "tools/call",
    { name: "update_word", arguments: { lookup_spelling: "must-not-exist" } },
    false
  );
  assert.equal(anonymousWriteEndpoint.status, 401);
  assert.equal(anonymousWriteEndpoint.body.error, "invalid_token");

  const editableTools = await rpc(env, accessToken, "/mcp-write", 2, "tools/list");
  assert.equal(editableTools.status, 200);
  assert.equal(editableTools.body.result.tools.length, 104);
  assert.ok(editableTools.body.result.tools.every((tool) => tool.securitySchemes[0].type === "oauth2"));
  assert.ok(editableTools.body.result.tools.some((tool) => tool.name === "vocab.create_notebook"));
  assert.ok(editableTools.body.result.tools.some((tool) => tool.name === "create_label"));
  assert.ok(editableTools.body.result.tools.some((tool) => tool.name === "update_label"));
  assert.ok(editableTools.body.result.tools.some((tool) => tool.name === "remove_words_from_notebook" && tool.annotations.destructiveHint));

  const unauthorized = await rpc(
    env,
    accessToken,
    "/mcp-write",
    3,
    "tools/call",
    { name: "create_notebook", arguments: { name: "Unauthorized" } },
    false
  );
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.body.error, "invalid_token");
  assert.match(unauthorized.headers.get("WWW-Authenticate"), /oauth-protected-resource\/mcp-write/);

  const tokenParts = accessToken.split(".");
  tokenParts[2] = (tokenParts[2][0] === "A" ? "B" : "A") + tokenParts[2].slice(1);
  const tampered = await rpc(
    env,
    tokenParts.join("."),
    "/mcp-write",
    30,
    "tools/call",
    { name: "list_notebooks", arguments: {} }
  );
  assert.equal(tampered.status, 401);
  assert.equal(tampered.body.error, "invalid_token");

  const readVerifier = "read-only-pkce-verifier-0123456789abcdefghijklmnopqrstuvwxyz";
  const readAuthorizationParams = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: await pkceChallenge(readVerifier),
    code_challenge_method: "S256",
    scope: "vocab:read",
    state: "read-only-state",
  });
  const readForm = await handleMcpRoute(new Request("http://127.0.0.1/oauth/authorize?" + readAuthorizationParams, {
    headers: { Cookie: browserCookie },
  }), env);
  readAuthorizationParams.set("csrf_token", csrfToken(await readForm.text()));
  readAuthorizationParams.set("api_key", env.VOCAB_MCP_API_KEY);
  const readAuthorization = await handleMcpRoute(
    new Request("http://127.0.0.1/oauth/authorize", {
      method: "POST",
      headers: browserHeaders,
      body: readAuthorizationParams,
    }),
    env
  );
  assert.equal(readAuthorization.status, 302);
  const readCode = new URL(readAuthorization.headers.get("Location")).searchParams.get("code");
  const readTokenResponse = await handleMcpRoute(
    new Request("http://127.0.0.1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: readCode,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: readVerifier,
      }),
    }),
    env
  );
  assert.equal(readTokenResponse.status, 200);
  const readAccessToken = (await readTokenResponse.json()).access_token;
  const readOnlyCall = await rpc(
    env,
    readAccessToken,
    "/mcp-write",
    31,
    "tools/call",
    { name: "list_notebooks", arguments: {} }
  );
  assert.equal(readOnlyCall.status, 200);
  assert.equal(readOnlyCall.body.result.isError, false);
  const forbiddenWrite = await rpc(
    env,
    readAccessToken,
    "/mcp-write",
    32,
    "tools/call",
    { name: "create_notebook", arguments: { name: "Forbidden" } }
  );
  assert.equal(forbiddenWrite.status, 403);
  assert.equal(forbiddenWrite.body.error, "insufficient_scope");

  const createdNotebook = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      4,
      "tools/call",
      {
        name: "vocab.create_notebook",
        arguments: {
          name: "医学部重要語彙",
          description: "MCP integration test",
          chapters: [
            {
              subtitle: "基礎",
              sections: [{ subtitle: "動詞" }, { subtitle: "名詞" }],
            },
          ],
        },
      },
      true
    )
  );
  assert.equal(createdNotebook.created, true);
  assert.equal(createdNotebook.chapters.length, 1);
  assert.equal(createdNotebook.sections.length, 2);
  const listId = createdNotebook.notebook.id;
  const sectionId = createdNotebook.sections[0].id;
  const secondSectionId = createdNotebook.sections[1].id;
  const firstChapterId = createdNotebook.chapters[0].id;

  const updatedNotebook = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      41,
      "tools/call",
      {
        name: "update_notebook",
        arguments: {
          list_id: listId,
          description: "Updated by integration test",
          section_label: "Unit",
          chapter_label: "Module",
        },
      },
      true
    )
  );
  assert.equal(updatedNotebook.notebook.sectionLabel, "Unit");
  assert.equal(updatedNotebook.notebook.chapterLabel, "Module");

  const secondChapter = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      42,
      "tools/call",
      {
        name: "create_chapter",
        arguments: { list_id: listId, subtitle: "応用" },
      },
      true
    )
  );
  assert.equal(secondChapter.created, true);
  const secondChapterId = secondChapter.chapter.id;

  const updatedChapter = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      43,
      "tools/call",
      {
        name: "update_chapter",
        arguments: { list_id: listId, chapter_id: secondChapterId, description: "応用語彙" },
      },
      true
    )
  );
  assert.equal(updatedChapter.chapter.description, "応用語彙");

  const temporaryChapter = toolResult(
    await rpc(env, accessToken, "/mcp-write", 430, "tools/call", {
      name: "create_chapter",
      arguments: { list_id: listId, subtitle: "一時Chapter" },
    }, true)
  );
  const deletedChapter = toolResult(
    await rpc(env, accessToken, "/mcp-write", 4301, "tools/call", {
      name: "delete_chapter",
      arguments: { list_id: listId, chapter_id: temporaryChapter.chapter.id },
    }, true)
  );
  assert.equal(deletedChapter.deleted, true);

  const group = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      431,
      "tools/call",
      {
        name: "create_group",
        arguments: { list_id: listId, chapter_id: secondChapterId, subtitle: "文型・補語" },
      },
      true
    )
  );
  assert.equal(group.created, true);
  const groupId = group.group.id;

  const updatedGroup = toolResult(
    await rpc(env, accessToken, "/mcp-write", 432, "tools/call", {
      name: "update_group",
      arguments: { list_id: listId, group_id: groupId, subtitle: "文型・構文" },
    }, true)
  );
  assert.equal(updatedGroup.group.subtitle, "文型・構文");

  const temporaryGroup = toolResult(
    await rpc(env, accessToken, "/mcp-write", 433, "tools/call", {
      name: "create_group",
      arguments: { list_id: listId, chapter_id: secondChapterId, subtitle: "一時Group" },
    }, true)
  );
  const deletedGroup = toolResult(
    await rpc(env, accessToken, "/mcp-write", 434, "tools/call", {
      name: "delete_group",
      arguments: { list_id: listId, group_id: temporaryGroup.group.id },
    }, true)
  );
  assert.equal(deletedGroup.deleted, true);

  const thirdSection = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      44,
      "tools/call",
      {
        name: "create_section",
        arguments: { list_id: listId, chapter_id: secondChapterId, subtitle: "形容詞" },
      },
      true
    )
  );
  assert.equal(thirdSection.created, true);
  const thirdSectionId = thirdSection.section.id;

  const updatedSection = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      45,
      "tools/call",
      {
        name: "update_section",
        arguments: { list_id: listId, section_id: thirdSectionId, group_id: groupId, description: "重要形容詞" },
      },
      true
    )
  );
  assert.equal(updatedSection.section.description, "重要形容詞");
  assert.equal(updatedSection.section.groupId, groupId);

  const reorderedChapters = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      46,
      "tools/call",
      {
        name: "reorder_chapters",
        arguments: { list_id: listId, chapter_ids: [secondChapterId, firstChapterId] },
      },
      true
    )
  );
  assert.deepEqual(reorderedChapters.chapterIds, [secondChapterId, firstChapterId]);

  const reorderedSections = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      47,
      "tools/call",
      {
        name: "reorder_sections",
        arguments: {
          list_id: listId,
          sections: [
            { section_id: thirdSectionId, chapter_id: secondChapterId },
            { section_id: sectionId, chapter_id: firstChapterId },
            { section_id: secondSectionId, chapter_id: firstChapterId },
          ],
        },
      },
      true
    )
  );
  assert.equal(reorderedSections.sectionCount, 3);

  const reorderedNotebooks = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      48,
      "tools/call",
      { name: "reorder_notebooks", arguments: { list_ids: [secondListId, listId] } },
      true
    )
  );
  assert.deepEqual(reorderedNotebooks.listIds, [secondListId, listId]);

  const structure = toolResult(
    await rpc(env, accessToken, "/mcp-write", 49, "tools/call", {
      name: "get_notebook_structure",
      arguments: { list_id: listId },
    })
  );
  assert.equal(Number(structure.chapters[0].id), secondChapterId);
  assert.equal(Number(structure.chapters[0].sections[0].id), thirdSectionId);

  const createdWords = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      5,
      "tools/call",
      {
        name: "create_words",
        arguments: {
          list_id: listId,
          section_id: sectionId,
          words: [
            {
              spelling: "abandon",
              pronunciation: "əbændən",
              related_words: "desertion, withdrawal",
              senses: [{ pos: "動", meaning: "捨てる", is_primary: true }],
              examples: [{ sentence: "They abandoned the plan.", translation: "彼らは計画を断念した。" }],
              tags: { "custom:medical": "important" },
            },
            { spelling: "benign", senses: [{ pos: "形", meaning: "【医】良性の" }] },
          ],
        },
      },
      true
    )
  );
  assert.equal(createdWords.createdCount, 2);
  const abandonId = createdWords.created.find((word) => word.spelling === "abandon").id;
  const benignId = createdWords.created.find((word) => word.spelling === "benign").id;

  const createdLabel = toolResult(
    await rpc(env, accessToken, "/mcp-write", 54, "tools/call", {
      name: "create_label",
      arguments: { list_id: listId, section_id: sectionId, name: "追加・適用" },
    }, true)
  );
  assert.equal(createdLabel.created, true);
  const labelId = createdLabel.label.id;

  const labeled = toolResult(
    await rpc(env, accessToken, "/mcp-write", 55, "tools/call", {
      name: "move_words",
      arguments: { list_id: listId, word_ids: [abandonId], section_id: sectionId, label_id: labelId },
    }, true)
  );
  assert.equal(labeled.labelId, labelId);

  const labeledListing = toolResult(
    await rpc(env, accessToken, "/mcp-write", 56, "tools/call", {
      name: "list_words",
      arguments: { list_id: listId, query: "abandon" },
    })
  );
  assert.equal(labeledListing.words[0].labelName, "追加・適用");

  const labeledStructure = toolResult(
    await rpc(env, accessToken, "/mcp-write", 57, "tools/call", {
      name: "get_notebook_structure",
      arguments: { list_id: listId },
    })
  );
  const labeledSection = labeledStructure.chapters.flatMap((chapter) => chapter.sections).find((section) => Number(section.id) === sectionId);
  assert.equal(labeledSection.labels[0].name, "追加・適用");
  // Metadata-only edits must never update a membership row, even to its
  // existing values: those writes change revisions and fan out publication.
  const metadataRows = (await db.prepare("SELECT word_id,no,branch,section_id,label_id FROM list_items WHERE list_id=? ORDER BY no,branch").bind(listId).all()).results;
  await db.exec(`CREATE TRIGGER test_metadata_membership_guard BEFORE UPDATE ON list_items WHEN OLD.list_id = '${listId.replaceAll("'", "''")}' BEGIN SELECT RAISE(ABORT, 'metadata edit rewrote membership'); END;`);
  const labelRenamed = toolResult(await rpc(env, accessToken, "/mcp-write", 570, "tools/call", {
    name:"update_label", arguments:{list_id:listId,label_id:labelId,name:"語法"}
  }, true));
  assert.equal(labelRenamed.label.name,"語法");
  const sectionRenamed = toolResult(await rpc(env, accessToken, "/mcp-write", 571, "tools/call", {
    name:"update_section", arguments:{list_id:listId,section_id:sectionId,subtitle:"基本動詞",description:"名称だけ変更"}
  }, true));
  assert.equal(sectionRenamed.section.subtitle,"基本動詞");
  assert.equal(sectionRenamed.section.description,"名称だけ変更");
  assert.deepEqual((await db.prepare("SELECT word_id,no,branch,section_id,label_id FROM list_items WHERE list_id=? ORDER BY no,branch").bind(listId).all()).results,metadataRows);
  await db.exec("DROP TRIGGER test_metadata_membership_guard;");


  const derivedWord = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      52,
      "tools/call",
      {
        name: "create_words",
        arguments: {
          list_id: listId,
          section_id: sectionId,
          words: [
            {
              spelling: "abandonment",
              derived_from_word_id: abandonId,
              senses: [{ pos: "名", meaning: "放棄" }],
            },
          ],
        },
      },
      true
    )
  );
  assert.equal(derivedWord.createdCount, 1);

  const familyListing = toolResult(
    await rpc(env, accessToken, "/mcp-write", 53, "tools/call", {
      name: "list_words",
      arguments: { list_id: listId, query: "abandon" },
    })
  );
  const abandonMembership = familyListing.words.find((word) => word.spelling === "abandon");
  const derivedMembership = familyListing.words.find((word) => word.spelling === "abandonment");
  assert.equal(derivedMembership.no, abandonMembership.no);
  assert.equal(derivedMembership.branch, 1);

  const duplicate = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      6,
      "tools/call",
      { name: "create_words", arguments: { words: [{ spelling: "Abandon" }] } },
      true
    )
  );
  assert.equal(duplicate.createdCount, 0);
  assert.equal(duplicate.duplicateCount, 1);

  const unattachedWord = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      50,
      "tools/call",
      {
        name: "create_words",
        arguments: { words: [{ spelling: "lesion", senses: [{ pos: "名", meaning: "病変" }] }] },
      },
      true
    )
  );
  assert.equal(unattachedWord.createdCount, 1);
  const lesionId = unattachedWord.created[0].id;

  const addedExisting = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      51,
      "tools/call",
      {
        name: "add_words_to_notebook",
        arguments: { list_id: listId, section_id: thirdSectionId, spellings: ["lesion"] },
      },
      true
    )
  );
  assert.equal(addedExisting.addedCount, 1);
  assert.equal(addedExisting.added[0].id, lesionId);

  const updatedWord = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      7,
      "tools/call",
      {
        name: "update_word",
        arguments: {
          word_id: abandonId,
          notes: "重要語",
          usage_caution: true,
          senses: [{ pos: "動", meaning: "〔通例〕を捨てる", is_primary: true }],
        },
      },
      true
    )
  );
  assert.equal(updatedWord.updated, true);

  const wordDetail = toolResult(
    await rpc(env, accessToken, "/mcp-write", 8, "tools/call", {
      name: "get_word",
      arguments: { word_id: abandonId },
    })
  );
  assert.equal(wordDetail.notes, "重要語");
  assert.equal(wordDetail.relatedWords, "desertion, withdrawal");
  assert.equal(wordDetail.usageCaution, true);
  assert.equal(wordDetail.senses[0].meaning, "(通例)を捨てる");

  const moved = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      9,
      "tools/call",
      { name: "move_words", arguments: { list_id: listId, word_ids: [benignId], section_id: null } },
      true
    )
  );
  assert.equal(moved.movedCount, 1);

  const wrongConfirmation = await rpc(
    env,
    accessToken,
    "/mcp-write",
    10,
    "tools/call",
    {
      name: "remove_words_from_notebook",
      arguments: { list_id: listId, word_ids: [benignId], confirm_notebook_name: "wrong" },
    },
    true
  );
  assert.equal(wrongConfirmation.body.result.isError, true);

  const removed = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      11,
      "tools/call",
      {
        name: "remove_words_from_notebook",
        arguments: { list_id: listId, word_ids: [benignId], confirm_notebook_name: "医学部重要語彙" },
      },
      true
    )
  );
  assert.equal(removed.removedCount, 1);
  assert.equal(removed.masterWordsDeleted, false);

  const benignDetail = toolResult(
    await rpc(env, accessToken, "/mcp-write", 12, "tools/call", {
      name: "get_word",
      arguments: { word_id: benignId },
    })
  );
  assert.equal(benignDetail.spelling, "benign");
  assert.equal(benignDetail.senses[0].meaning, "(医)良性の");
  assert.equal(benignDetail.notebooks.length, 0);

  const auditLog = toolResult(
    await rpc(
      env,
      accessToken,
      "/mcp-write",
      13,
      "tools/call",
      { name: "list_recent_changes", arguments: { limit: 100 } },
      true
    )
  );
  assert.ok(auditLog.changes.length >= 15);
  assert.ok(auditLog.changes.every((change) => change.actor !== "anonymous:mcp"));
  assert.ok(auditLog.changes.some((change) => change.actor === "oauth:" + clientId));

  // Exercise the new transaction/revision protocol against actual D1, with OAuth.
  const idiomCall = async (name, args = {}) => rpc(env, accessToken, "/mcp-write", 1001, "tools/call", {
    name, arguments: { list_id: listId, ...args },
  });
  const idiomRevision = async () => toolResult(await idiomCall("get_idiom_structure")).revision;
  toolResult(await idiomCall("update_idiom_structure", { expected_revision: await idiomRevision(), sections: [
    { section_key: "mcp-test", subtitle: "MCP test", chapter_key: "mcp-chapter", chapter_subtitle: "MCP chapter", chapter_order: 0, sort_order: 0 },
  ] }));
  const idiomCreated = toolResult(await idiomCall("create_idioms", { expected_revision: await idiomRevision(), idioms: [
    { phrase: "test expression", section_key: "mcp-test", meanings: [{ meaning: "テスト", word_ids: [] }] },
  ] }));
  const idiomId = idiomCreated.created[0].id;
  const oldIdiomRevision = await idiomRevision();
  toolResult(await idiomCall("update_idiom", { expected_revision: oldIdiomRevision, idiom_id: idiomId, notes: "Saved via OAuth" }));
  assert.equal((await idiomCall("update_idiom", { expected_revision: oldIdiomRevision, idiom_id: idiomId, notes: "Stale" })).body.result.isError, true);
  assert.equal(toolResult(await idiomCall("get_idiom", { idiom_id: idiomId })).idiom.notes, "Saved via OAuth");
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM idiom_mcp_guard").first()).n, 0);

  console.log("MCP write integration test passed");
} finally {
  await miniflare.dispose();
  rmSync(stateDir, { recursive: true, force: true });
}
