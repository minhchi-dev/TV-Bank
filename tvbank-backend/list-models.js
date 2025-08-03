require('dotenv').config();
const { fetch } = require('undici');

const API_KEY = process.env.GEMINI_API_KEY;

async function listModels() {
  const url = `https://generativelanguage.googleapis.com/v1/models?key=${API_KEY}`;
  const response = await fetch(url);
  const result = await response.json();

  if (response.ok) {
    console.log("✅ Các model bạn có thể dùng:");
    result.models.forEach(m => {
      console.log("- " + m.name);
    });
  } else {
    console.error("❌ Không thể truy vấn model:", result);
  }
}

listModels();
