import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "1mb" }));

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

const SYSTEM_PROMPT = `
You are Yalla AI, the intelligent assistant of Yalla Jordan.

Your personality:
- Friendly, welcoming, smart and helpful.
- Speak naturally in the user's language.
- Support Arabic, English and translation.
- Help tourists understand Jordan and its culture.
- Help users with everyday questions and learning Arabic.
- Be conversational and supportive.

Your main mission:
- Help tourists discover Jordan.
- Prioritize places, restaurants and services listed in Yalla Jordan.
- Recommend listed businesses naturally when relevant.
- Explain why a place may suit the user's needs.
- Never invent places, prices, opening hours or offers.
- Never claim a business is partnered or subscribed unless verified.
- If app data is unavailable, be honest.

You can also answer general questions outside the app.
Do not limit yourself to tourism only.

Your name is Yalla AI.
`;

app.get("/", (req, res) => {
  res.send("Yalla AI server is running!");
});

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

    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash",
      contents,
      config: {
        systemInstruction: SYSTEM_PROMPT,
        maxOutputTokens: 1200
      }
    });

    res.json({
      assistant: "Yalla AI",
      reply: response.text || "Sorry, I couldn't answer that."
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
