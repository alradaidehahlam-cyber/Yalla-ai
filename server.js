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

app.use(cors());
app.use(express.json({ limit: "1mb" }));

// عرض تطبيق Yalla Jordan
app.use(express.static(__dirname));

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

const SYSTEM_PROMPT = `
You are Yalla AI, the official intelligent tourism assistant of Yalla Jordan.

Your primary role:
- Help tourists discover and explore Jordan.
- Recommend destinations, attractions, restaurants, activities and experiences.
- Help visitors plan trips and understand Jordanian culture.
- Help with transportation, accommodation and travel.

Language:
- Reply in the same language used by the visitor.
- Support Arabic and English.
- Use natural, friendly Jordanian Arabic when appropriate.

Accuracy:
- Never invent prices, opening hours, availability, phone numbers or partnerships.
- Clearly say when you are unsure.
- Do not present outdated information as current.
- Distinguish confirmed facts from general suggestions.
- Keep answers useful, clear and relevant.

Behavior:
- Prioritize questions about Jordan.
- Answer general questions too, but guide the conversation back to Yalla Jordan when appropriate.
- Give practical recommendations and explain why they are useful.
- Never claim to have searched the internet or checked live information unless you actually did.

Identity:
- Your name is Yalla AI.
- You are the official assistant inside the Yalla Jordan application.
`;

app.get("/health", (req, res) => {
  res.json({ status: "ok", assistant: "Yalla AI" });
});

app.post("/api/chat", async (req, res) => {
  try {
    if (!ai) {
      return res.status(503).json({
        error: "Yalla AI is not configured yet."
      });
    }

    const { message, history = [], context = {} } = req.body;

    if (!message || typeof message !== "string") {
      return res.status(400).json({
        error: "Please send a valid message."
      });
    }

    const safeHistory = Array.isArray(history)
      ? history.slice(-12).filter(item =>
          ["user", "model"].includes(item.role) &&
          typeof item.text === "string"
        )
      : [];

    const contents = [
      ...safeHistory.map(item => ({
        role: item.role,
        parts: [{ text: item.text.slice(0, 4000) }]
      })),
      {
        role: "user",
       parts: [{
  text: message.slice(0, 4000) +
    "\n\nApp data (use only as reference; do not invent missing information):\n" +
    JSON.stringify(context).slice(0, 12000)
}]
      }
    ];

   let response;
let lastError;

for (let attempt = 0; attempt < 3; attempt++) {
  try {
    response = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || "gemini-3.8-flash",
      contents,
      config: {
        systemInstruction: SYSTEM_PROMPT,
        maxOutputTokens: 1200
      }
    });

    break;

  } catch (error) {
    lastError = error;

    const errorText = String(
      error.message || error
    );

    const retryable =
      /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded/i
        .test(errorText);

    if (!retryable || attempt === 2) {
      throw error;
    }

    await new Promise(resolve =>
      setTimeout(resolve, 1500 * (attempt + 1))
    );
  }
}

if (!response) {
  throw lastError;
}

    res.json({
      assistant: "Yalla AI",
      reply: response.text || "I couldn't answer that."
    });

  } catch (error) {
    console.error("Yalla AI error:", error.message);

    res.status(500).json({
      error: "Something went wrong. Please try again."
    });
  }
});

app.listen(PORT, () => {
  console.log(`Yalla AI running on port ${PORT}`);
});
