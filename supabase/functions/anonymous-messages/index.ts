import { withSupabase } from "npm:@supabase/server@1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function validSenderToken(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
}

function validUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export default {
  fetch: withSupabase({ auth: "none" }, async (request, ctx): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

    try {
      const ownerSecret = Deno.env.get("ANONYMOUS_MESSAGES_OWNER_KEY");
      if (!ownerSecret) {
        console.error("Missing ANONYMOUS_MESSAGES_OWNER_KEY function secret.");
        return jsonResponse({ error: "The messaging service is not configured." }, 500);
      }

      // The server wrapper supplies a privileged client. Never expose it to the browser.
      const supabase = ctx.supabaseAdmin;
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== "object") return jsonResponse({ error: "Invalid request body." }, 400);
      const action = typeof body.action === "string" ? body.action : "";

      const ownerAuthorized = (key: unknown): key is string =>
        typeof key === "string" && key.length > 0 && constantTimeEqual(key, ownerSecret);

      if (action === "submit") {
        const message = typeof body.message === "string" ? body.message.trim() : "";
        if (!message || message.length > 1000) {
          return jsonResponse({ error: "Messages must contain between 1 and 1000 characters." }, 400);
        }
        if (!validSenderToken(body.senderToken)) {
          return jsonResponse({ error: "Invalid sender token." }, 400);
        }

        const senderTokenHash = await sha256Hex(body.senderToken);

        // Rate limit: 5 per browser and 30 in total every 10 minutes.
        const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
        const recent = () => supabase
          .from("anonymous_messages")
          .select("id", { count: "exact", head: true })
          .gte("created_at", since);
        const [mine, all] = await Promise.all([
          recent().eq("sender_token_hash", senderTokenHash),
          recent(),
        ]);
        if (mine.error || all.error) {
          console.error("Rate limit check failed:", mine.error ?? all.error);
          return jsonResponse({ error: "Could not save your message." }, 500);
        }
        if ((mine.count ?? 0) >= 5 || (all.count ?? 0) >= 30) {
          return jsonResponse({ error: "Too many messages. Try again in a few minutes." }, 429);
        }

        const { error } = await supabase.from("anonymous_messages").insert({
          message,
          sender_token_hash: senderTokenHash,
        });
        if (error) {
          console.error("Anonymous message insert failed:", error);
          return jsonResponse({ error: "Could not save your message." }, 500);
        }
        return jsonResponse({ ok: true });
      }

      if (action === "inbox") {
        if (!validSenderToken(body.senderToken)) {
          return jsonResponse({ error: "Invalid sender token." }, 400);
        }
        const senderTokenHash = await sha256Hex(body.senderToken);
        const { data, error } = await supabase
          .from("anonymous_messages")
          .select("id,message,created_at,reply,replied_at")
          .eq("sender_token_hash", senderTokenHash)
          .order("created_at", { ascending: false })
          .limit(100);
        if (error) {
          console.error("Anonymous sender inbox query failed:", error);
          return jsonResponse({ error: "Could not load your messages." }, 500);
        }
        return jsonResponse({ messages: data ?? [] });
      }

      if (action === "owner_verify") {
        if (!ownerAuthorized(body.ownerKey)) return jsonResponse({ ok: false });
        return jsonResponse({ ok: true });
      }

      if (action === "owner_list") {
        if (!ownerAuthorized(body.ownerKey)) return jsonResponse({ error: "Unauthorized" }, 401);
        const { data, error } = await supabase
          .from("anonymous_messages")
          .select("id,message,created_at,reply,replied_at")
          .order("created_at", { ascending: false })
          .limit(500);
        if (error) {
          console.error("Anonymous owner inbox query failed:", error);
          return jsonResponse({ error: "Could not load the owner inbox." }, 500);
        }
        return jsonResponse({ messages: data ?? [] });
      }

      if (action === "owner_reply") {
        if (!ownerAuthorized(body.ownerKey)) return jsonResponse({ error: "Unauthorized" }, 401);
        const messageId = body.messageId;
        const reply = typeof body.reply === "string" ? body.reply.trim() : "";
        if (!validUuid(messageId)) return jsonResponse({ error: "Invalid message ID." }, 400);
        if (!reply || reply.length > 3000) {
          return jsonResponse({ error: "Replies must contain between 1 and 3000 characters." }, 400);
        }

        const { data, error } = await supabase
          .from("anonymous_messages")
          .update({ reply, replied_at: new Date().toISOString() })
          .eq("id", messageId)
          .select("id")
          .maybeSingle();
        if (error) {
          console.error("Anonymous reply update failed:", error);
          return jsonResponse({ error: "Could not save the reply." }, 500);
        }
        if (!data) return jsonResponse({ error: "Message not found." }, 404);
        return jsonResponse({ ok: true });
      }

      if (action === "owner_delete") {
        if (!ownerAuthorized(body.ownerKey)) return jsonResponse({ error: "Unauthorized" }, 401);
        if (!validUuid(body.messageId)) return jsonResponse({ error: "Invalid message ID." }, 400);
        const { error } = await supabase.from("anonymous_messages").delete().eq("id", body.messageId);
        if (error) {
          console.error("Anonymous message delete failed:", error);
          return jsonResponse({ error: "Could not delete the message." }, 500);
        }
        return jsonResponse({ ok: true });
      }

      return jsonResponse({ error: "Unknown action." }, 400);
    } catch (error) {
      console.error("Anonymous messaging function error:", error);
      return jsonResponse({ error: "Unexpected messaging service error." }, 500);
    }
  }),
};
