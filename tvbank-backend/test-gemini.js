require('dotenv').config();
const { GoogleGenerativeAI } = require('@google/generative-ai');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY, {
  apiEndpoint: "https://generativelanguage.googleapis.com/v1",
});

async function run() {
  const model = genAI.getGenerativeModel({ model: "gemini-pro" });

  const chat = model.startChat({ history: [] });

  const result = await chat.sendMessage("Chào bạn, hiện có sản phẩm vay nào tốt không?");
  const response = await result.response;
  console.log(response.text());
}

run();
