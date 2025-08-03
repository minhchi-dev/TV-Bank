// Hàm đăng xuất
let chatHistory = [];
function logout() {
    localStorage.removeItem('loggedInUsername'); // Xóa tên đăng nhập khi đăng xuất
    window.location.href = 'index.html'; // Quay lại trang đăng nhập
}

// --- Hiển thị tên đăng nhập ---
document.addEventListener('DOMContentLoaded', function() {
    const username = localStorage.getItem('loggedInUsername');
    if (username) {
        document.getElementById('userGreeting').textContent = `Xin chào, ${username}!`;
    } else {
        document.getElementById('userGreeting').textContent = `Xin chào, Khách hàng!`;
    }
});
function maximizeChatbot() {
  const widget = document.getElementById('chatbotWidget');
  widget.classList.toggle('fullscreen');
}

// --- Chatbot Logic ---
const chatbotWidget = document.getElementById('chatbotWidget');
const chatbotMessages = document.getElementById('chatbotMessages');
const chatbotInput = document.getElementById('chatbotInput');
const sendChatbotBtn = document.getElementById('sendChatbotBtn');
const chatbotToggleBubble = document.getElementById('chatbotToggleBubble'); // Nút nổi
const closeChatbotBtn = document.querySelector('.close-chatbot-btn');

// Hàm bật/tắt hiển thị chatbot và bong bóng
function toggleChatbot() {
    chatbotWidget.classList.toggle('active');
    chatbotToggleBubble.classList.toggle('hidden'); // Ẩn/hiện bong bóng
}

// Gán sự kiện cho nút đóng (nếu chưa gán trong HTML)
if (closeChatbotBtn) {
    closeChatbotBtn.addEventListener('click', function(e) {
        e.preventDefault();
        toggleChatbot(); // Sẽ ẩn widget và hiện bubble
    });
}

// Event listener for sending message
sendChatbotBtn.addEventListener('click', sendMessage);
chatbotInput.addEventListener('keypress', function(e) {
    if (e.key === 'Enter') {
        sendMessage();
    }
});

async function sendMessage() {
  const userMessage = chatbotInput.value.trim();
  const username = localStorage.getItem('loggedInUsername');
  console.log('Gửi tin nhắn:', { userMessage, username }); // Debug

  if (userMessage === '' || !username) {
    console.error('Thiếu tin nhắn hoặc tên đăng nhập');
    const errorMessageDiv = document.createElement('div');
    errorMessageDiv.classList.add('message', 'bot-message', 'error');
    errorMessageDiv.textContent = 'Vui lòng đăng nhập để sử dụng chatbot.';
    chatbotMessages.appendChild(errorMessageDiv);
    chatbotMessages.scrollTop = chatbotMessages.scrollHeight;
    return;
  }

  // Hiển thị tin nhắn người dùng
  const userMessageDiv = document.createElement('div');
  userMessageDiv.classList.add('message', 'user-message');
  userMessageDiv.textContent = userMessage;
  chatbotMessages.appendChild(userMessageDiv);

  // Thêm tin nhắn vào lịch sử cục bộ
  chatHistory.push({ sender: 'user', text: userMessage });

  chatbotInput.value = '';
  chatbotMessages.scrollTop = chatbotMessages.scrollHeight;

  // Gửi tin nhắn đến backend
  try {
    const response = await fetch('/api/chatbot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: userMessage, username })
    });

    const data = await response.json();
    const botResponse = data.reply || 'Tôi không thể trả lời câu hỏi này lúc này. Vui lòng thử lại sau.';

    // Vệ sinh chuỗi HTML để chỉ cho phép thẻ <br>
    const sanitizedResponse = DOMPurify.sanitize(botResponse, {
  ALLOWED_TAGS: ['br', 'img'],
  ALLOWED_ATTR: ['src', 'alt', 'style']
});


    // Hiển thị phản hồi của bot
    const botMessageDiv = document.createElement('div');
    botMessageDiv.classList.add('message', 'bot-message');
    botMessageDiv.innerHTML = sanitizedResponse; // Sử dụng innerHTML để render HTML
    chatbotMessages.appendChild(botMessageDiv);

    // Thêm phản hồi vào lịch sử cục bộ
    chatHistory.push({ sender: 'model', text: botResponse });

    chatbotMessages.scrollTop = chatbotMessages.scrollHeight;
  } catch (error) {
    console.error('Lỗi khi gửi tin nhắn đến chatbot:', error);
    const errorMessageDiv = document.createElement('div');
    errorMessageDiv.classList.add('message', 'bot-message', 'error');
    errorMessageDiv.textContent = 'Đã xảy ra lỗi khi kết nối với chatbot. Vui lòng thử lại sau.';
    chatbotMessages.appendChild(errorMessageDiv);
    chatbotMessages.scrollTop = chatbotMessages.scrollHeight;
  }
}