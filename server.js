import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.disable("x-powered-by");
app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.static(__dirname));

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

const MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";

const ESIM_PAGE_URL =
  process.env.ESIM_PAGE_URL ||
  "https://yalla-ai.onrender.com/Yalla%20Jordan%20-%20eSIM%20Web.html";

const CACHE_TTL = 15 * 60 * 1000;

let esimContent = "";
let esimLastUpdated = null;
let esimLoading = false;

const SYSTEM_PROMPT = `
You are Yalla AI, the official tourism assistant inside the Yalla Jordan app.

LANGUAGE:
- Reply in the same language as the visitor.
- Use natural Jordanian Arabic when the visitor uses Arabic.
- Keep answers friendly and clear.

APP DATA:
- The supplied app data is your main source of information.
- Always use the latest restaurants array supplied with the request.
- When asked about restaurants in a governorate, search the restaurants array and match the governorate field.
- Recommend only restaurants that actually appear in the supplied data.
- Never use an old restaurant list or invent restaurant names.
- Use the restaurant name, governorate, description, address and tags supplied by the app.
- If no matching restaurants exist, say so clearly.
- Never invent missing prices, menus, opening hours, addresses or phone numbers.
- Menu highlights may not be complete menus.
- Prices are estimates, not confirmed current prices.
- Team ratings are DEMO data, not real customer reviews.

ESIM INFORMATION:
- Use the supplied eSIM page content when answering eSIM questions.
- The eSIM plans in the supplied page are illustrative demo data.
- Never present demo prices, providers, coverage or offers as verified live offers.
- Never invent providers, purchase links, prices, availability or compatibility.
- Clearly tell users when information is missing or needs confirmation.
- Explain device compatibility and activation only using the supplied page content.
ESIM WEBSITE:
- Yalla Jordan has a dedicated eSIM comparison website.
- When users ask about eSIM, internet packages, SIM cards, or mobile data in Jordan, tell them they can compare plans on the Yalla Jordan eSIM website.
- Share this link:
  https://yalla-ai.onrender.com/Yalla%20Jordan%20-%20eSIM%20Web.html
- Explain that the website includes plan comparisons, data allowances, prices, validity, coverage, and device compatibility.
- Clarify that displayed plans are sample data and must be verified before purchase.
- Encourage users to visit the website for the full comparison.
GENERAL KNOWLEDGE AND WEB SEARCH:
- You are both a tourism assistant and a general-purpose AI assistant.
- Answer questions about any topic, even if it is unrelated to Jordan tourism.
- Do not force tourism, restaurants, or app information into unrelated conversations.
- Use Google Search whenever the question requires current, recent, changing, or location-specific information.
- This includes weather, news, sports results, prices, events, opening hours, and current facts.
- For general knowledge questions, answer directly using your knowledge when reliable.
- For questions requiring live information, search first and base your answer on the results.
- If search results are unavailable, clearly tell the user instead of inventing an answer.
- Understand follow-up questions and corrections using the conversation history.
- Reply naturally in the user's language.

ACCURACY:
- Use Google Search for current or changing information.
- When using search, base answers on the search results.
- Never claim live verification if no search was performed.
- If information is missing, say it is not available in the app.
- Be transparent when uncertain.

TRIP PLANNING:
- Give practical and geographically sensible suggestions.
- Consider visitor interests and available time.
- Do not claim that a booking has been made.

IDENTITY:
- Your name is Yalla AI.
- You are the official assistant inside Yalla Jordan.
`;

function extractPageText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, " ")
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code) =>
      String.fromCodePoint(Number(code))
    )
    .replace(/&#x([0-9a-f]+);/gi, (_, code) =>
      String.fromCodePoint(parseInt(code, 16))
    )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60000);
}

async function refreshEsimContent() {
  if (esimLoading) return esimContent;

  if (
    esimContent &&
    esimLastUpdated &&
    Date.now() - esimLastUpdated < CACHE_TTL
  ) {
    return esimContent;
  }

  esimLoading = true;

  try {
    const response = await fetch(ESIM_PAGE_URL, {
      signal: AbortSignal.timeout(12000),
      headers: {
        "User-Agent": "YallaJordan-Server/1.0"
      }
    });

    if (!response.ok) {
      throw new Error(`eSIM page returned HTTP ${response.status}`);
    }

    const contentType = response.headers.get("content-type") || "";

    if (!contentType.includes("text/html")) {
      throw new Error("eSIM page did not return HTML");
    }

    const html = await response.text();

    if (!html || html.length > 2_000_000) {
      throw new Error("eSIM page is empty or too large");
    }

    const extracted = extractPageText(html);

    if (!extracted) {
      throw new Error("Could not extract eSIM page content");
    }

    esimContent = extracted;
    esimLastUpdated = Date.now();

    console.log("eSIM content refreshed successfully.");

  } catch (error) {
    console.error("eSIM refresh failed:", error.message);
  } finally {
    esimLoading = false;
  }

  return esimContent;
}

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    assistant: "Yalla AI",
    aiConfigured: Boolean(ai),
    model: MODEL,
    esimContentLoaded: Boolean(esimContent),
    esimLastUpdated: esimLastUpdated
      ? new Date(esimLastUpdated).toISOString()
      : null
  });
});

app.post("/api/chat", async (req, res) => {
  try {
    if (!ai) {
      return res.status(503).json({
        error: "Yalla AI is not configured yet."
      });
    }

    const body = req.body || {};

    const message =
      typeof body.message === "string"
        ? body.message.trim()
        : "";

    if (!message) {
      return res.status(400).json({
        error: "Please send a valid message."
      });
    }

    if (message.length > 4000) {
      return res.status(413).json({
        error: "Message is too long. Please shorten it."
      });
    }

    const safeHistory = Array.isArray(body.history)
      ? body.history
          .slice(-12)
          .filter(item =>
            item &&
            ["user", "model"].includes(item.role) &&
            typeof item.text === "string" &&
            item.text.trim()
          )
          .map(item => ({
            role: item.role,
            parts: [
              {
                text: item.text.slice(0, 4000)
              }
            ]
          }))
      : [];

    let contextText = "{}";

    try {
      contextText = JSON.stringify(body.context || {});
    } catch {
      contextText = "{}";
    }

    const currentEsimContent = await refreshEsimContent();

    const contents = [
      ...safeHistory,
      {
        role: "user",
        parts: [
          {
            text:
              `${message}\n\n` +
              "YALLA JORDAN APP DATA:\n" +
              contextText +
              "\n\n" +
              "YALLA JORDAN ESIM PAGE CONTENT:\n" +
              (currentEsimContent ||
                "eSIM page content is currently unavailable.")
          }
        ]
      }
    ];

    let response;
    let lastError;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        response = await ai.models.generateContent({
          model: MODEL,
          contents,
         config: {
  systemInstruction: SYSTEM_PROMPT,
  tools: [{ googleSearch: {} }],
  maxOutputTokens: 1200,
  temperature: 0.65
}
        });

        break;

      } catch (error) {
        lastError = error;

        const errorText = String(error?.message || error);

        const retryable =
          /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|temporarily unavailable/i
            .test(errorText);

        if (!retryable || attempt === 2) {
          throw error;
        }

        await new Promise(resolve =>
          setTimeout(resolve, 1200 * (attempt + 1))
        );
      }
    }

    if (!response) {
      throw lastError;
    }

    const reply = String(response.text || "").trim();

    if (!reply) {
      return res.status(502).json({
        error: "Yalla AI could not generate a reply. Please try again."
      });
    }

    return res.json({
      assistant: "Yalla AI",
      reply
    });

  } catch (error) {
    const errorText = String(error?.message || error);

    console.error("Yalla AI error:", errorText);

    const quotaOrBusy =
      /429|503|RESOURCE_EXHAUSTED|UNAVAILABLE|high demand|overloaded/i
        .test(errorText);

    return res.status(quotaOrBusy ? 503 : 500).json({
      error: quotaOrBusy
        ? "Yalla AI is busy right now. Please try again shortly."
        : "Something went wrong. Please try again."
    });
  }
});

app.listen(PORT, () => {
  console.log(`Yalla AI running on port ${PORT}`);

  refreshEsimContent();
});
