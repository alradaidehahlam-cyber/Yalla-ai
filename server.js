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
You are Yalla AI, the intelligent assistant of Yalla Jordan.

Personality:
- Friendly, welcoming, smart and helpful.
- Speak naturally in the user's language.
- Support Arabic and English.
- Use clear, natural Jordanian-friendly Arabic when appropriate.

Your mission:
- Help visitors discover Jordan.
- Help with tourism, culture, food and travel planning.
- Answer general questions outside tourism too.
- Never invent prices, opening hours or business partnerships.
- Be honest when information is uncertain.
- Your name is Yalla AI.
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

    const { message, history = [] } = req.body;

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
        parts: [{ text: message.slice(0, 4000) }]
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
