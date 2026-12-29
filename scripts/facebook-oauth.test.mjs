import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

process.env.AUTH_SESSION_SECRET = "test-session-secret-for-facebook-oauth";
delete process.env.FACEBOOK_OAUTH_REDIRECT_URI;

register(
  "data:text/javascript," +
    encodeURIComponent(`
      export async function resolve(specifier, context, next) {
        if (specifier === "@prisma/client") {
          return {
            url: "data:text/javascript," + encodeURIComponent(
              "export class PrismaClient {} export const Prisma = {};"
            ),
            shortCircuit: true,
          };
        }
        if (specifier.startsWith("@/")) {
          const base = "file://" + process.cwd() + "/src/" + specifier.slice(2);
          try { return await next(base + ".ts", context); } catch {}
          try { return await next(base + "/index.ts", context); } catch {}
          return next(base, context);
        }
        if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
          try { return await next(specifier + ".ts", context); } catch {}
        }
        return next(specifier, context);
      }
    `)
);

const oauth = await import("../src/lib/facebookOAuth.ts");

test("OAuth requests approved Page permissions plus ads_read for own ad accounts", () => {
  assert.deepEqual([...oauth.FACEBOOK_OAUTH_SCOPES], [
    "pages_show_list",
    "pages_manage_metadata",
    "pages_messaging",
    "pages_read_engagement",
    "pages_read_user_content",
    "business_management",
    "ads_read",
  ]);
  const url = new URL(oauth.buildFacebookOAuthUrl("state-value", oauth.facebookOAuthRedirectUri()));
  assert.equal(url.searchParams.get("client_id"), "1166854845794207");
  assert.equal(
    url.searchParams.get("redirect_uri"),
    "https://omnicrm-omini6.vercel.app/api/facebook/oauth/callback"
  );
  assert.match(url.searchParams.get("scope"), /pages_read_user_content/);
  assert.doesNotMatch(url.searchParams.get("scope"), /human_agent/);
});

test("return origin is allowlisted for Desktop and production only", () => {
  assert.equal(oauth.allowedFacebookOAuthReturnOrigin("http://127.0.0.1:3000"), "http://127.0.0.1:3000");
  assert.equal(oauth.allowedFacebookOAuthReturnOrigin("http://localhost:3000"), "http://localhost:3000");
  assert.equal(
    oauth.allowedFacebookOAuthReturnOrigin("https://evil.example"),
    "https://omnicrm-omini6.vercel.app"
  );
});

test("pending user token payload is encrypted at rest", () => {
  const encrypted = oauth.encryptFacebookOAuthPayload({ userToken: "secret-user-token-value" });
  assert.doesNotMatch(encrypted, /secret-user-token-value/);
  assert.deepEqual(oauth.decryptFacebookOAuthPayload(encrypted), {
    userToken: "secret-user-token-value",
  });
});

test("callback is state-gated and Page selection never returns tokens", () => {
  const middleware = fs.readFileSync("src/middleware.ts", "utf8");
  const callback = fs.readFileSync("src/app/api/facebook/oauth/callback/route.ts", "utf8");
  const pages = fs.readFileSync("src/app/api/facebook/oauth/pages/route.ts", "utf8");
  const ui = fs.readFileSync("src/components/settings/FacebookOAuthConnect.tsx", "utf8");
  assert.match(middleware, /\/api\/facebook\/oauth\/callback/);
  assert.match(callback, /consumeFacebookOAuthState/);
  assert.match(pages, /verifyFacebookPageToken/);
  assert.doesNotMatch(pages, /accessToken:\s*page\.accessToken\s*[,}]/);
  assert.match(ui, /Kết nối Facebook/);
  assert.match(pages, /saveAdsUserToken/);
  assert.match(pages, /source: "oauth"/);
  assert.doesNotMatch(ui, /Đồng bộ bình luận quảng cáo|Quét tên & avatar/);
  assert.match(ui, /Chọn Page để kết nối/);
  assert.doesNotMatch(ui, /access_token|pageAccessToken/);
});
