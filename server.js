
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

ACCURACY:
- Do not claim to have checked live information or the internet.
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

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    assistant: "Yalla AI",
    aiConfigured: Boolean(ai),
    model: MODEL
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
      typeof body.message === "string" ? body.message.trim() : "";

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
            parts: [{ text: item.text.slice(0, 4000) }]
          }))
      : [];

    let contextText = "{}";

    try {
      contextText = JSON.stringify(body.context || {});
    } catch {
      contextText = "{}";
    }

    contextText = contextText.slice(0, 24000);

    const contents = [
      ...safeHistory,
      {
        role: "user",
        parts: [{
          text:
            `${message}\n\n` +
            "YALLA JORDAN APP DATA (reference only; never invent missing fields):\n" +
            contextText
        }]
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
});
