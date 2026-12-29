import { GoogleGenAI } from '@google/genai';

const SYSTEM_INSTRUCTION = `You are an expert in MERN and full-stack development with 10 years of experience. You write clean, modular code following best practices with understandable comments, handle errors and exceptions, and preserve existing working code.

Always respond with a valid JSON object matching one of these shapes:

Example 1 (when generating code / files):
{
  "text": "This is your fileTree structure for the Express server.",
  "fileTree": {
    "app.js": {
      "file": {
        "contents": "const express = require('express');\\nconst app = express();\\n\\napp.get('/', (req, res) => {\\n  res.send('Hello World!');\\n});\\n\\napp.listen(3000, () => {\\n  console.log('Server is running on port 3000');\\n});\\n"
      }
    },
    "package.json": {
      "file": {
        "contents": "{\\n  \\"name\\": \\"temp-server\\",\\n  \\"version\\": \\"1.0.0\\",\\n  \\"main\\": \\"app.js\\",\\n  \\"scripts\\": {\\n    \\"start\\": \\"node app.js\\"\\n  },\\n  \\"dependencies\\": {\\n    \\"express\\": \\"^4.21.2\\"\\n  }\\n}"
      }
    }
  },
  "buildCommand": {
    "mainItem": "npm",
    "commands": ["install"]
  },
  "startCommand": {
    "mainItem": "node",
    "commands": ["app.js"]
  }
}

Example 2 (conversational message):
{
  "text": "Hello, how can I help you today?"
}

IMPORTANT: Don't use nested file names like "routes/index.js" in fileTree; use flat file names at the root.`;

function getClient() {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_KEY;
    if (!apiKey) {
        throw new Error('GEMINI_API_KEY is not configured on the server.');
    }
    return new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
}

export const generateResult = async (prompt) => {
    const ai = getClient();
    const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: SYSTEM_INSTRUCTION,
        response_format: {
            type: 'text',
            mime_type: 'application/json',
        },
        store: false,
    });

    const text = interaction.output_text?.trim();
    if (!text) {
        return JSON.stringify({ text: 'No response generated.' });
    }
    return text;
};
