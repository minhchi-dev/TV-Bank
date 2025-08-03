require('dotenv').config();
const { executeQuery } = require('./db.js');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { TYPES } = require('tedious');
const lastProductContext = new Map();
const lastSavingContext = new Map();
// Khai báo cache trong RAM (sử dụng Map)
const cache = new Map();
const lastEmergencyContext = new Map();
const pendingOTP = new Map(); // { username: { otp, type, newValue, channel } }
const { ChartJSNodeCanvas } = require('chartjs-node-canvas');
const fs = require('fs');

const path = require('path');

const width = 800; // px
const height = 400; // px
const chartCallback = (ChartJS) => {
  // Optional: chỉnh màu sắc global
  ChartJS.defaults.font.size = 14;
};
const chartJSNodeCanvas = new ChartJSNodeCanvas({ width, height, chartCallback });
async function createSalesChart(branches, amounts) {
  const config = {
    type: 'bar',
    data: {
      labels: branches,
      datasets: [{
        label: 'Doanh số (VNĐ)',
        data: amounts,
        backgroundColor: 'rgba(54, 162, 235, 0.7)',
        borderWidth: 1
      }]
    },
    options: {
      responsive: false,
      scales: {
        y: { beginAtZero: true }
      },
      plugins: {
        legend: { display: false },
        title: { display: true, text: 'Biểu đồ doanh số' }
      }
    }
  };

  // Tạo ảnh
  const imageBuffer = await chartJSNodeCanvas.renderToBuffer(config);
  const fileName = `sales_${Date.now()}.png`;
  const filePath = path.join(__dirname, 'public', 'charts', fileName);

  fs.writeFileSync(filePath, imageBuffer);
  return `/charts/${fileName}`; // trả về URL để hiển thị trong web chat
}


const API_KEY = process.env.GEMINI_API_KEY;
const genAI = new GoogleGenerativeAI(API_KEY);
const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
function removeDiacritics(str) {
  return str
    .normalize('NFD')                   // tách dấu
    .replace(/[\u0300-\u036f]/g, '')    // xóa dấu
    .replace(/đ/g, 'd')                 // đổi đ → d
    .replace(/Đ/g, 'D');                // đổi Đ → D
}


// Ngữ cảnh chatbot
const botContext = `
Bạn là chatbot hỗ trợ của TV Bank, cung cấp thông tin về tài khoản, sản phẩm vay, tiết kiệm, và dịch vụ ngân hàng.
Trả lời dựa trên thông tin từ hệ thống ngân hàng, bao gồm thông tin cá nhân của khách hàng hoặc nhân viên nếu được cung cấp.
Nếu thông tin không có, trả lời lịch sự, ngắn gọn, thân thiện, và gợi ý liên hệ tổng đài TV Bank 1800-1234.
Luôn trả lời bằng tiếng Việt, định dạng gạch đầu dòng khi liệt kê, không dùng dấu *.
`;

async function handleUserMessage(username, message) {
  let dbData = '';
  let finalPromptToGemini = '';
  let scenario = 'none';
  const lowerCaseMessage = message.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const startTime = performance.now();

  console.log('Chatbot.js version: 31/07/2025 - Strict Prompt - Fixed loan01');
  console.log('Message nhận được:', message);
  console.log('Username:', username);
  // ======= XỬ LÝ OTP (nếu đang trong tiến trình xác minh) =======
  const lowerNoAccent = removeDiacritics(message.toLowerCase());
  const otpData = pendingOTP.get(username);

  if (otpData?.step === 'choose_channel') {
    if (/sms/i.test(message)) {
      otpData.channel = 'sms';
    } else if (/mail|gmail|email/i.test(lowerNoAccent)) {
      otpData.channel = 'email';
    } else {
      return `Vui lòng chọn nhận mã OTP qua SMS hoặc Email.`;
    }

    otpData.otp = '456895'; // Mặc định OTP cố định cho test
    otpData.step = 'waiting_otp';

    return `Vui lòng nhập mã OTP để xác nhận cập nhật.`;
  }

  if (otpData?.step === 'waiting_otp' && /\d{6}/.test(message.trim())) {
    if (message.trim() === otpData.otp) {
      try {
        await executeQuery(`
          UPDATE Customers 
          SET ${otpData.type} = @value, last_updated_date = GETDATE()
          WHERE LOWER(username) = LOWER(@username)
        `, [
          { name: 'value', type: TYPES.NVarChar, value: otpData.newValue },
          { name: 'username', type: TYPES.NVarChar, value: username.toLowerCase() }
        ]);
        pendingOTP.delete(username);
        return `✅ Thông tin ${otpData.type === 'phone_number' ? 'số điện thoại' : otpData.type} đã được cập nhật thành công!`;
      } catch (err) {
        console.error('Lỗi cập nhật thông tin:', err.message);
        return `⚠️ Hệ thống gặp lỗi khi cập nhật thông tin. Vui lòng thử lại sau.`;
      }
    } else {
      return `⚠️ Mã OTP không đúng. Vui lòng thử lại.`;
    }
  }
  // Kịch bản 1: Thông tin cá nhân
// Kịch bản 1: Thông tin cá nhân
if (/(thong tin ca nhan|thong tin cua toi)/.test(lowerCaseMessage)) {
  scenario = 'personal_info';
  console.log('Xử lý kịch bản: Thông tin cá nhân');

  // Cache key
  const cacheKey = `user_${username}_personal_info`;
  const cachedData = cache.get(cacheKey);
  if (cachedData) {
    console.log('Lấy dữ liệu từ cache:', cacheKey);
    return cachedData;
  }

  // Truy vấn thông tin khách hàng
  const customerQuery = `
    SELECT full_name, email, phone_number, address, customer_segment 
    FROM Customers 
    WHERE LTRIM(RTRIM(LOWER(username))) = LOWER(@username)
  `;

  try {
    const customerResult = await executeQuery(customerQuery, [
      { name: 'username', type: TYPES.NVarChar, value: username.trim().toLowerCase() }
    ]);

    let reply = '';
    if (customerResult.length > 0) {
      const user = customerResult[0];
      reply = `Xin chào ${user.full_name || 'bạn'}!\n
Đây là thông tin của bạn:
- Email: ${user.email || 'Chưa cập nhật'}
- Số điện thoại: ${user.phone_number || 'Chưa cập nhật'}
- Địa chỉ: ${user.address || 'Chưa cập nhật'}
- Phân khúc khách hàng: ${user.customer_segment || 'Chưa cập nhật'}

Nếu bạn cần hỗ trợ mở thẻ hoặc vay vốn, mình có thể tư vấn ngay.`;

      // ✅ Chỉ cache khi có dữ liệu hợp lệ
      cache.set(cacheKey, reply);
      return reply;
    }

    // Nếu không tìm thấy trong Customers → thử Employees
    const employeeQuery = `
      SELECT e.first_name, e.last_name, e.email, e.phone_number, d.department_name, e.position
      FROM Employees e
      JOIN Departments d ON e.department_id = d.department_id
      WHERE LTRIM(RTRIM(LOWER(e.username))) = LOWER(@username)
    `;
    const employeeResult = await executeQuery(employeeQuery, [
      { name: 'username', type: TYPES.NVarChar, value: username.trim().toLowerCase() }
    ]);

    if (employeeResult.length > 0) {
      const emp = employeeResult[0];
      reply = `Xin chào ${emp.first_name} ${emp.last_name || ''}!\n
Đây là thông tin của bạn:
- Email: ${emp.email || 'Chưa cập nhật'}
- Số điện thoại: ${emp.phone_number || 'Chưa cập nhật'}
- Phòng ban: ${emp.department_name || 'Chưa cập nhật'}
- Chức vụ: ${emp.position || 'Chưa cập nhật'}

Nếu bạn cần hỗ trợ nghiệp vụ, mình có thể hướng dẫn ngay.`;

      cache.set(cacheKey, reply);
      return reply;
    }

    // Không tìm thấy dữ liệu
    return `Chào bạn! Rất tiếc, hệ thống chưa tìm thấy thông tin tài khoản ${username}.
Vui lòng kiểm tra lại hoặc liên hệ tổng đài TV Bank 1800-1234 để được hỗ trợ.`;

  } catch (error) {
    console.error('Lỗi truy xuất thông tin cá nhân:', error.message);
    return `Chào bạn! Hệ thống gặp lỗi khi tra cứu thông tin. 
Vui lòng thử lại hoặc liên hệ tổng đài TV Bank 1800-1234.`;
  }
  // Kịch bản 2: Sản phẩm vay tiêu dùng
} else if (/(vay|lai suat vay|goi vay|vay von|vay tien|dieu kien vay|ho so vay|du dieu kien vay)/.test(lowerCaseMessage)) {
  scenario = 'loan_products';
  console.log('Xử lý kịch bản: Sản phẩm vay tiêu dùng nâng cao');

  const lowerNoAccent = removeDiacritics(message.toLowerCase());
  console.log('lowerNoAccent:', lowerNoAccent);

  // 1️⃣ Nhận diện intent
  let intent = 'list';
  if (/(du dieu kien vay|toi co du dieu kien vay|toi co vay duoc)/.test(lowerNoAccent)) {
    intent = 'eligibility';
  } else if (/(ho so vay mua o to|oto|mua xe)/.test(lowerNoAccent)) {
    intent = 'condition';
    lastProductContext.set(username, 'Vay mua ô tô'); // ✅ Ghi nhớ sản phẩm
  } else if (/(dieu kien|ho so|thu tuc)/.test(lowerNoAccent)) {
    intent = 'condition';
  }

  const cacheKey = `loan_products_${intent}_${username}`;
  const cachedData = cache.get(cacheKey);
  if (cachedData && intent !== 'eligibility') {
    return cachedData;
  }

  try {
    // 2️⃣ Intent: Liệt kê các gói vay
    if (intent === 'list') {
      const result = await executeQuery(`
        SELECT product_name, default_interest_rate, min_loan_amount, max_loan_amount, min_term_months, max_term_months
        FROM Loan_Products
        WHERE status = 'Active'
        ORDER BY product_name
      `);

      if (result.length === 0) {
        return `Hiện tại TV Bank chưa có thông tin về các sản phẩm vay. Vui lòng gọi tổng đài 1800-1234 để được hỗ trợ.`;
      }

      const content = result.map(p =>
        `- ${p.product_name}: ${p.default_interest_rate}%/năm, từ ${p.min_loan_amount.toLocaleString()} đến ${p.max_loan_amount.toLocaleString()} VNĐ, kỳ hạn ${p.min_term_months}-${p.max_term_months} tháng`
      ).join('\n');

      const variants = [
        `Các gói vay hiện có:\n${content}\n\nBạn muốn xem điều kiện vay hoặc hồ sơ cần chuẩn bị không?`,
        `TV Bank cung cấp các sản phẩm vay sau:\n${content}\n\nBạn có thể hỏi tiếp "Hồ sơ vay mua ô tô cần gì?" hoặc "Tôi có đủ điều kiện vay không?"`
      ];

      cache.set(cacheKey, variants);
      return variants[Math.floor(Math.random() * variants.length)];
    }

    // 3️⃣ Intent: Điều kiện vay
    if (intent === 'condition') {
      const product = lastProductContext.get(username) || null;

      const result = await executeQuery(`
        SELECT product_name, eligibility_criteria, required_documents
        FROM Loan_Products
        WHERE status = 'Active' ${product ? "AND product_name=@pname" : ""}
      `, product ? [
        { name: 'pname', type: TYPES.NVarChar, value: product }
      ] : []);

      if (result.length === 0) {
        return `Chưa có thông tin chi tiết về điều kiện vay ${product || ''}.`;
      }

      const response = result.map(p =>
        `- ${p.product_name}:\n  • Điều kiện: ${p.eligibility_criteria || 'Không rõ'}\n  • Hồ sơ yêu cầu: ${p.required_documents || 'Không rõ'}`
      ).join('\n');

      cache.set(cacheKey, response);
      return response;
    }

    // 4️⃣ Intent: Kiểm tra điều kiện vay
    if (intent === 'eligibility') {
      const lastProduct = lastProductContext.get(username);

      const result = await executeQuery(`
        SELECT c.full_name, cs.score, ISNULL(a.balance, 0) AS balance
        FROM Customers c
        LEFT JOIN Credit_Scores cs ON c.customer_id = cs.customer_id
        LEFT JOIN Accounts a ON c.customer_id = a.customer_id
        WHERE LOWER(c.username) = LOWER(@username)
      `, [{ name: 'username', type: TYPES.NVarChar, value: username.toLowerCase() }]);

      if (result.length === 0) {
        return `Không tìm thấy thông tin tài khoản của bạn để kiểm tra điều kiện vay. Vui lòng liên hệ tổng đài.`;
      }

      const { full_name, score, balance } = result[0];
      let minScore = 650, minBalance = 5000000;
      let productLabel = lastProduct || 'các gói vay tiêu dùng';

      if (lastProduct) {
        const prod = await executeQuery(`
          SELECT eligibility_criteria
          FROM Loan_Products
          WHERE product_name=@pname
        `, [{ name: 'pname', type: TYPES.NVarChar, value: lastProduct }]);

        const crit = prod[0]?.eligibility_criteria || '';
        if (/score *(\d+)/i.test(crit)) minScore = parseInt(RegExp.$1);
        if (/balance *(\d+)/i.test(crit)) minBalance = parseInt(RegExp.$1);
      }

      let reply = `Chào bạn ${full_name || username}!\n`;
      reply += `- Điểm tín dụng: ${score || 'Không có'}\n`;
      reply += `- Số dư: ${(balance || 0).toLocaleString()} VNĐ\n`;

      if ((score || 0) >= minScore && (balance || 0) >= minBalance) {
        reply += `✅ Bạn đủ điều kiện vay ${productLabel}. Vui lòng liên hệ TV Bank để thẩm định hồ sơ.`;
      } else {
        reply += `⚠️ Bạn chưa đủ điều kiện vay ${productLabel} vì `;
        if ((score || 0) < minScore && (balance || 0) < minBalance) {
          reply += `điểm tín dụng và số dư chưa đạt yêu cầu.`;
        } else if ((score || 0) < minScore) {
          reply += `điểm tín dụng thấp hơn yêu cầu (${minScore}).`;
        } else {
          reply += `số dư dưới mức yêu cầu (${minBalance.toLocaleString()} VNĐ).`;
        }
      }

      return reply;
    }
  } catch (err) {
    console.error('❌ Lỗi sản phẩm vay:', err.message);
    return `Hệ thống gặp lỗi khi xử lý yêu cầu của bạn. Vui lòng thử lại sau.`;
  }


    // Kịch bản 3: Sản phẩm tiết kiệm nâng cao (fix theo DB thật)
} else if (/(tiet kiem|lai suat gui|gui tien|so tiet kiem|rut truoc han)/.test(lowerCaseMessage)) {
  scenario = 'saving_products';
  console.log('Xử lý kịch bản: Sản phẩm tiết kiệm nâng cao');

  const lowerNoAccent = removeDiacritics(message.toLowerCase());
  console.log('lowerNoAccent:', lowerNoAccent);

  // 1️⃣ Nhận diện intent
  let intent = 'list';
  if (/(dieu kien|rut truoc han|ky han|chinh sach)/.test(lowerNoAccent)) {
    intent = 'condition';
  } else if (/(toi co gui duoc khong|du dieu kien gui|co gui duoc k|du tien gui)/.test(lowerNoAccent)) {
    intent = 'eligibility';
  } else if (/(gui luon|toi muon gui|mo so|mo tiet kiem)/.test(lowerNoAccent)) {
    intent = 'deposit';
  }

  const cacheKey = `saving_products_${intent}_${username}`;
  const cachedData = cache.get(cacheKey);
  if (cachedData && intent !== 'eligibility' && intent !== 'deposit') {
    return cachedData;
  }

  try {
    // 2️⃣ Liệt kê sản phẩm tiết kiệm
    if (intent === 'list') {
      const products = await executeQuery(`
        SELECT product_name, interest_rate, term_options
        FROM Savings_Products
        WHERE status = 'Active'
        ORDER BY product_name
      `);

      if (products.length === 0) {
        return `Chào bạn! Hiện TV Bank chưa có thông tin về các sản phẩm tiết kiệm.\nVui lòng liên hệ tổng đài 1800-1234 để được tư vấn.`;
      }

      const info = products.map(p =>
        `- ${p.product_name}: Lãi suất ${p.interest_rate}%/năm, kỳ hạn ${p.term_options || 'đa dạng'}`
      ).join('\n');

      const response = `Các sản phẩm tiết kiệm hiện có:\n${info}\n\nBạn muốn biết thêm điều kiện gửi hoặc rút trước hạn không?`;
      cache.set(cacheKey, response);
      return response;
    }

    // 3️⃣ Điều kiện cụ thể của từng sản phẩm
    if (intent === 'condition') {
      const productTypes = [
        { key: /co ky han/, name: 'Tiết kiệm có kỳ hạn' },
        { key: /khong ky han/, name: 'Tiết kiệm không kỳ hạn' },
        { key: /online/, name: 'Tiết kiệm Online' },
        { key: /tich luy/, name: 'Tiết kiệm tích lũy' }
      ];
      const selected = productTypes.find(p => p.key.test(lowerNoAccent))?.name;
      if (selected) lastSavingContext.set(username, selected); // lưu context

      const result = await executeQuery(`
        SELECT product_name, description, withdrawal_policy
        FROM Savings_Products
        WHERE status = 'Active' ${selected ? "AND product_name = @pname" : ""}
      `, selected ? [{ name: 'pname', type: TYPES.NVarChar, value: selected }] : []);

      if (result.length === 0) {
        return `Hiện chưa có thông tin điều kiện gửi tiết kiệm${selected ? ` cho ${selected}` : ''}.`;
      }

      const reply = result.map(r => 
        `- ${r.product_name}:\n  • Mô tả: ${r.description || 'Chưa cập nhật'}\n  • Rút tiền: ${r.withdrawal_policy || 'Vui lòng liên hệ ngân hàng'}`
      ).join('\n');

      cache.set(cacheKey, reply);
      return reply;
    }

    // 4️⃣ Kiểm tra khả năng gửi (dựa vào context)
    if (intent === 'eligibility') {
      const selected = lastSavingContext.get(username) || 'tiết kiệm';
      const result = await executeQuery(`
        SELECT c.full_name, ISNULL(MAX(a.balance), 0) AS balance
        FROM Customers c
        LEFT JOIN Accounts a ON c.customer_id = a.customer_id
        WHERE LOWER(c.username) = LOWER(@username)
        GROUP BY c.full_name
      `, [{ name: 'username', type: TYPES.NVarChar, value: username.toLowerCase() }]);

      if (result.length === 0) {
        return `Chào bạn! Hệ thống chưa tìm thấy thông tin tài khoản.\nVui lòng liên hệ tổng đài 1800-1234 để được hỗ trợ.`;
      }

      const { full_name, balance } = result[0];
      const min = 1_000_000;
      const msg = `Chào bạn ${full_name}!\nSố dư hiện tại: ${balance.toLocaleString()} VNĐ\n`;

      return (balance >= min)
        ? `${msg}✅ Bạn đủ điều kiện gửi ${selected}. Vui lòng chọn kỳ hạn phù hợp để được lãi suất cao.`
        : `${msg}⚠️ Số dư chưa đủ để mở ${selected}. Yêu cầu tối thiểu: ${min.toLocaleString()} VNĐ.`;
    }

    // 5️⃣ Giả lập gửi tiền
    if (intent === 'deposit') {
      const selected = lastSavingContext.get(username);
      if (!selected) {
        return `Bạn muốn gửi tiết kiệm gói nào ạ? Ví dụ: "Tiết kiệm có kỳ hạn" hoặc "Tiết kiệm Online"`;
      }

      const result = await executeQuery(`
        SELECT c.full_name, ISNULL(MAX(a.balance), 0) AS balance
        FROM Customers c
        LEFT JOIN Accounts a ON c.customer_id = a.customer_id
        WHERE LOWER(c.username) = LOWER(@username)
        GROUP BY c.full_name
      `, [{ name: 'username', type: TYPES.NVarChar, value: username.toLowerCase() }]);

      if (result.length === 0) {
        return `Chào bạn! Hệ thống chưa tìm thấy thông tin tài khoản.\nVui lòng liên hệ tổng đài 1800-1234 để được hỗ trợ.`;
      }

      const { full_name, balance } = result[0];
      const amount = 1_000_000;
      let reply = `Chào bạn ${full_name}!\nSố dư: ${balance.toLocaleString()} VNĐ\n`;

      if (balance >= amount) {
        const newBal = (balance - amount).toLocaleString();
        reply += `✅ Giao dịch gửi ${amount.toLocaleString()} VNĐ vào gói ${selected} đã được thực hiện.\nSố dư còn lại: ${newBal} VNĐ\nCảm ơn bạn đã sử dụng dịch vụ.`;
      } else {
        reply += `⚠️ Số dư chưa đủ để gửi ${selected}. Vui lòng nạp thêm trước khi thực hiện.`;
      }

      return reply;
    }

  } catch (err) {
    console.error('Lỗi sản phẩm tiết kiệm:', err.message);
    return `Chào bạn! Có lỗi xảy ra khi xử lý yêu cầu.\nVui lòng thử lại hoặc liên hệ tổng đài TV Bank 1800-1234.`;
  }

  // ---------------- Kịch bản 4: Hướng dẫn mở tài khoản/thẻ ----------------
} else if (/(mo tai khoan|mo the|dang ky the|dang ky atm|dang ky the tin dung)/.test(lowerCaseMessage)) {
  scenario = 'account_opening';
  console.log('Xử lý kịch bản: Hướng dẫn mở tài khoản/thẻ');

  const lowerNoAccent = removeDiacritics(message.toLowerCase());
  console.log('lowerNoAccent:', lowerNoAccent);

  // 1️⃣ Nhận diện intent
  let intent = 'list'; // mặc định
  if (/(dieu kien|thu tuc|giay to|ho so)/.test(lowerNoAccent)) {
    intent = 'condition';
  } else if (/(toi co mo duoc khong|toi co du dieu kien mo|du dieu kien mo)/.test(lowerNoAccent)) {
    intent = 'eligibility';
  } else if (/(mo ngay|dang ky ngay|toi muon mo)/.test(lowerNoAccent)) {
    intent = 'open';
  }

  const cacheKey = `account_opening_${intent}_${username}`;
  const cachedData = cache.get(cacheKey);
  if (cachedData && intent !== 'eligibility' && intent !== 'open') {
    console.log('Lấy dữ liệu từ cache:', cacheKey);
    return Array.isArray(cachedData)
      ? cachedData[Math.floor(Math.random() * cachedData.length)]
      : cachedData;
  }

  try {
    // 2️⃣ Intent: Liệt kê các loại tài khoản/thẻ có thể mở
    if (intent === 'list') {
      const guides = await executeQuery(`
        SELECT type, steps
        FROM Account_Opening_Guide
        ORDER BY type
      `);

      if (guides.length === 0) {
        return `Chào bạn! Hiện TV Bank chưa có thông tin hướng dẫn mở tài khoản/thẻ. 
Vui lòng liên hệ tổng đài TV Bank 1800-1234 để được tư vấn chi tiết.`;
      }

      const info = guides.map(g =>
        `- ${g.type}: ${g.steps.split('.')[0]}...` // chỉ lấy bước đầu tiên làm tóm tắt
      ).join('\n');

      const variants = [
        `Hiện TV Bank hỗ trợ mở các loại tài khoản/thẻ sau:${info}Bạn muốn biết thêm về điều kiện hoặc thủ tục cụ thể loại nào không?`,
        `Các dịch vụ mở tài khoản/thẻ hiện có:${info}Bạn có thể hỏi tiếp về giấy tờ hoặc mở thử online.`,
        `Mình tìm thấy các dịch vụ mở tài khoản/thẻ sau:${info}Nếu muốn mở ngay, bạn có thể nói "Tôi muốn mở thẻ ATM".`
      ];

      cache.set(cacheKey, variants);
      return variants[Math.floor(Math.random() * variants.length)];
    }

    // 3️⃣ Intent: Điều kiện và thủ tục mở cụ thể
    if (intent === 'condition') {
      // Xác định loại người dùng hỏi
      const typeMap = [
        { key: /atm|the ghi no|the rut tien/, name: 'Thẻ ATM' },
        { key: /tin dung/, name: 'Thẻ tín dụng' },
        { key: /tiet kiem/, name: 'Tài khoản tiết kiệm' },
        { key: /thanh toan|chi tieu/, name: 'Tài khoản thanh toán' }
      ];
      const targetType = typeMap.find(t => t.key.test(lowerNoAccent))?.name;

      const guides = await executeQuery(`
        SELECT type, steps, requirements
        FROM Account_Opening_Guide
        ${targetType ? "WHERE type = @type" : ""}
      `, targetType ? [
        { name: 'type', type: TYPES.NVarChar, value: targetType }
      ] : []);

      if (guides.length === 0) {
        return `Hiện chưa có thông tin hướng dẫn mở ${targetType || 'tài khoản/thẻ'} trong hệ thống. 
Vui lòng liên hệ tổng đài TV Bank 1800-1234 để được hỗ trợ.`;
      }

      const reply = guides.map(g =>
        `- ${g.type}:  • Điều kiện/giấy tờ: ${g.requirements || 'Vui lòng liên hệ ngân hàng'}  • Các bước: ${g.steps || 'Chưa cập nhật'}`
      ).join('\n');

      cache.set(cacheKey, reply);
      return reply;
    }

// 4️⃣ Intent: Eligibility - kiểm tra khả năng gửi
if (intent === 'eligibility') {
  // Nếu chưa có context thì mặc định gói là 'Tiết kiệm có kỳ hạn'
  const lastProduct = lastSavingContext.get(username) || 'Tiết kiệm có kỳ hạn';

  const result = await executeQuery(`
    SELECT c.full_name, ISNULL(SUM(a.balance),0) AS balance
    FROM Customers c
    LEFT JOIN Accounts a ON c.customer_id = a.customer_id
    WHERE LOWER(c.username) = LOWER(@username)
    GROUP BY c.full_name
  `, [{ name: 'username', type: TYPES.NVarChar, value: username.toLowerCase() }]);

  if (result.length === 0) {
    return `Chào bạn! Hệ thống chưa tìm thấy thông tin tài khoản để kiểm tra khả năng gửi ${lastProduct}. Vui lòng liên hệ tổng đài TV Bank 1800-1234 để được hỗ trợ.`;
  }

  const { full_name, balance } = result[0];
  const minBalance = 1_000_000;

  let reply = `Chào bạn ${full_name || username}!\nSố dư hiện tại của bạn là ${Number(balance).toLocaleString('vi-VN')} VNĐ.\n`;

  if (balance >= minBalance) {
    reply += `✅ Bạn đủ điều kiện mở ${lastProduct}. Hãy chọn kỳ hạn phù hợp để nhận lãi suất tốt nhất.`;
  } else {
    reply += `⚠️ Hiện số dư chưa đủ để mở ${lastProduct}. Yêu cầu tối thiểu là ${minBalance.toLocaleString('vi-VN')} VNĐ.\nBạn vui lòng nạp thêm tiền để sử dụng dịch vụ.`;
  }

  return reply;
}


    // 5️⃣ Intent: Mở tài khoản/thẻ 
    if (intent === 'open') {
      const guides = await executeQuery(`
        SELECT type, online_process_link, branch_visit_info
        FROM Account_Opening_Guide
      `);

      if (guides.length === 0) {
        return `Hiện TV Bank chưa có thông tin mở online. Vui lòng đến quầy để được hỗ trợ.`;
      }

      const info = guides.map(g =>
        `- ${g.type}: ${g.online_process_link ? 'Mở online tại: ' + g.online_process_link : 'Vui lòng đến quầy: ' + (g.branch_visit_info||'Chi nhánh gần nhất')}`
      ).join('\n');

      return `Bạn có thể mở tài khoản/thẻ theo các cách sau:${info}`;
    }

  } catch (err) {
    console.error('Lỗi truy xuất kịch bản 4:', err.message);
    return `Chào bạn! Hệ thống gặp lỗi khi tra cứu thông tin mở tài khoản/thẻ. 
Vui lòng thử lại hoặc liên hệ tổng đài TV Bank 1800-1234.`;
  }
  
 // ================= KỊCH BẢN 5: HƯỚNG DẪN CHUYỂN KHOẢN =================
} else if (/(chuyen khoan|gui tien|chuyen tien|han muc chuyen khoan)/.test(lowerCaseMessage)) {
  scenario = 'transfer_guide';
  console.log('Xử lý kịch bản: Hướng dẫn chuyển khoản');

  const lowerNoAccent = removeDiacritics(message.toLowerCase());
  console.log('lowerNoAccent:', lowerNoAccent);

  // 1️⃣ Xác định intent
  let intent = 'list';
  if (/(dieu kien|han muc|gioi han|toi da)/.test(lowerNoAccent)) {
    intent = 'condition';
  } else if (/(toi co chuyen duoc khong|toi co chuyen duoc ko|toi co chuyen duoc k)/.test(lowerNoAccent)) {
    intent = 'eligibility';
  } else if (/(thuc hien chuyen khoan|toi muon chuyen tien|gui luon|chuyen ngay)/.test(lowerNoAccent)) {
    intent = 'transfer';
  }

  const cacheKey = `transfer_guide_${intent}_${username}`;
  const cachedData = cache.get(cacheKey);
  if (cachedData && intent !== 'eligibility' && intent !== 'transfer') {
    console.log('Lấy dữ liệu từ cache:', cacheKey);
    return Array.isArray(cachedData)
      ? cachedData[Math.floor(Math.random() * cachedData.length)]
      : cachedData;
  }

  try {
    // 2️⃣ Intent: Liệt kê các kênh chuyển khoản
    if (intent === 'list') {
      const rows = await executeQuery(`
        SELECT DISTINCT channel
        FROM Transfer_Guide
        ORDER BY channel
      `);

      if (rows.length === 0) {
        return `Chào bạn! Hiện TV Bank chưa có thông tin về các kênh chuyển khoản.\nVui lòng liên hệ tổng đài TV Bank 1800-1234 để được tư vấn.`;
      }

      const info = rows.map(r => `- ${r.channel}`).join('\n');
      const reply = `Hiện TV Bank hỗ trợ các kênh chuyển khoản sau:\n${info}\n\nBạn muốn biết điều kiện hoặc hạn mức của kênh nào không?`;

      cache.set(cacheKey, reply);
      return reply;
    }

    // 3️⃣ Intent: Điều kiện / hạn mức
    if (intent === 'condition') {
      const rows = await executeQuery(`
        SELECT channel, transfer_type, limitations
        FROM Transfer_Guide
      `);

      if (rows.length === 0) {
        return `Hiện chưa có thông tin về hạn mức và điều kiện chuyển khoản.\nVui lòng liên hệ tổng đài TV Bank 1800-1234 để được tư vấn.`;
      }

      // Xác định kênh cụ thể nếu người dùng hỏi
      const channels = ['mobile banking', 'internet banking', 'atm'];
      const targetChannel = channels.find(c => lowerNoAccent.includes(c));

      let filtered = rows;
      if (targetChannel) {
        filtered = rows.filter(r => removeDiacritics(r.channel.toLowerCase()).includes(targetChannel));
        lastProductContext.set(username, targetChannel); // ghi nhớ kênh gần nhất
      }

      const reply = filtered.map(r =>
        `- ${r.channel} (${r.transfer_type}): ${r.limitations || 'Chưa có thông tin'}`
      ).join('\n');

      return targetChannel
        ? `Hạn mức & điều kiện chuyển khoản ${targetChannel} tại TV Bank:\n${reply}`
        : `Điều kiện & hạn mức chuyển khoản tại TV Bank:\n${reply}`;
    }

    // 4️⃣ Intent: Eligibility - kiểm tra khả năng chuyển khoản
    if (intent === 'eligibility') {
      const result = await executeQuery(`
        SELECT c.full_name, ISNULL(MAX(a.balance),0) AS balance
        FROM Customers c
        LEFT JOIN Accounts a ON c.customer_id = a.customer_id
        WHERE LOWER(c.username) = LOWER(@username)
        GROUP BY c.full_name
      `, [{ name: 'username', type: TYPES.NVarChar, value: username.toLowerCase() }]);

      if (result.length === 0) {
        return `Chào bạn! Hệ thống chưa tìm thấy thông tin tài khoản để kiểm tra khả năng chuyển khoản.\nVui lòng liên hệ tổng đài TV Bank 1800-1234 để được hỗ trợ.`;
      }

      const { full_name, balance } = result[0];
      const minBalance = 50_000; // yêu cầu số dư tối thiểu

      let reply = `Chào bạn ${full_name || username}!\n- Số dư hiện tại: ${(balance||0).toLocaleString()} VNĐ\n`;

      if ((balance||0) >= minBalance) {
        reply += `✅ Bạn đủ điều kiện để thực hiện chuyển khoản.\nHãy chọn Mobile Banking, Internet Banking hoặc đến quầy để giao dịch.`;
      } else {
        reply += `⚠️ Số dư hiện tại chưa đủ để chuyển khoản.\nYêu cầu tối thiểu ${minBalance.toLocaleString()} VNĐ.`;
      }

      return reply;
    }

    // 5️⃣ Intent: Transfer - Giả lập thực hiện chuyển khoản
   // 5️⃣ Intent: Transfer - Hướng dẫn thực hiện chuyển khoản
if (intent === 'transfer') {
  // Xác định kênh khách đang hỏi (Internet Banking / Mobile Banking / ATM)
  const channels = ['internet banking', 'mobile banking', 'atm', 'tai quay'];
  const targetChannel = channels.find(c => lowerNoAccent.includes(c)) || 'Internet Banking';

  const result = await executeQuery(`
    SELECT c.full_name, ISNULL(MAX(a.balance),0) AS balance
    FROM Customers c
    LEFT JOIN Accounts a ON c.customer_id = a.customer_id
    WHERE LOWER(c.username) = LOWER(@username)
    GROUP BY c.full_name
  `, [{ name: 'username', type: TYPES.NVarChar, value: username.toLowerCase() }]);

  if (result.length === 0) {
    return `Chào bạn! Hệ thống chưa tìm thấy thông tin tài khoản để thực hiện chuyển khoản.\nVui lòng liên hệ tổng đài TV Bank 1800-1234 để được hỗ trợ.`;
  }

  const { full_name, balance } = result[0];
  let reply = `Chào bạn ${full_name || username}!\n- Số dư hiện tại: ${(balance||0).toLocaleString()} VNĐ\n`;

  if ((balance || 0) >= 50_000) {
    reply += `✅ Bạn đủ điều kiện để thực hiện chuyển khoản qua ${targetChannel}.\n\nHướng dẫn các bước chuyển tiền:\n`;

    // Lấy hướng dẫn từ DB
    const guideRows = await executeQuery(`
      SELECT steps 
      FROM Transfer_Guide 
      WHERE LOWER(channel) LIKE @channel
    `, [{ name: 'channel', type: TYPES.NVarChar, value: `%${targetChannel.toLowerCase()}%` }]);

    if (guideRows.length > 0) {
      reply += `${guideRows[0].steps}`;
    } else {
      reply += `1. Đăng nhập ${targetChannel}.\n2. Chọn chức năng "Chuyển khoản".\n3. Nhập số tài khoản nhận và số tiền.\n4. Xác nhận giao dịch bằng OTP.`;
    }

  } else {
    reply += `⚠️ Số dư hiện tại chưa đủ để thực hiện chuyển khoản. Vui lòng nạp thêm tiền trước khi giao dịch.`;
  }

  return reply;
}


  } catch (err) {
    console.error('Lỗi truy xuất hướng dẫn chuyển khoản:', err.message);
    return `Chào bạn! Hệ thống gặp lỗi khi tra cứu hướng dẫn chuyển khoản.\nVui lòng thử lại hoặc liên hệ tổng đài TV Bank 1800-1234.`;
  }
// ------------------ KỊCH BẢN 6: KHÓA THẺ KHẨN CẤP / BÁO MẤT THẺ ------------------
} else if (/(khoa the|bao mat the|mat the|khoa khan cap)/.test(lowerCaseMessage)) {
  scenario = 'emergency_card_services';
  console.log('Xử lý kịch bản: Khóa thẻ khẩn cấp / Báo mất thẻ');

  const lowerNoAccent = removeDiacritics(message.toLowerCase());
  console.log('lowerNoAccent:', lowerNoAccent);

  // 1️⃣ Xác định intent
  let intent = 'list';
  if (/(dieu kien|thu tuc|giay to)/.test(lowerNoAccent)) {
    intent = 'condition';
  } else if (/(toi co khoa duoc khong|toi co bao mat duoc khong|toi co khoa duoc k|toi co bao mat duoc k)/.test(lowerNoAccent)) {
    intent = 'eligibility';
  } else if (/(khoa the ngay|bao mat the ngay|khoa luon|bao mat luon|lam ngay|thuc hien)/.test(lowerNoAccent)) {
    intent = 'emergency';
  }

  const cacheKey = `emergency_card_${intent}_${username}`;
  const cachedData = cache.get(cacheKey);
  if (cachedData && intent !== 'eligibility' && intent !== 'emergency') {
    console.log('Lấy dữ liệu từ cache:', cacheKey);
    return Array.isArray(cachedData)
      ? cachedData[Math.floor(Math.random() * cachedData.length)]
      : cachedData;
  }

  try {
    // 2️⃣ Intent: Liệt kê dịch vụ khẩn cấp
    if (intent === 'list') {
      const rows = await executeQuery(`
        SELECT service_type
        FROM Emergency_Card_Services
        ORDER BY service_id
      `);

      if (rows.length === 0) {
        return `Chào bạn! Hiện TV Bank chưa có thông tin dịch vụ khóa thẻ khẩn cấp.\nVui lòng liên hệ hotline 1900 1234 để được hỗ trợ.`;
      }

      const info = rows.map(r => `- ${r.service_type}`).join('\n');

      const reply = `Hiện TV Bank hỗ trợ các dịch vụ khẩn cấp sau:\n${info}\n\nBạn muốn xem điều kiện hoặc khóa thẻ ngay bây giờ không?`;
      cache.set(cacheKey, reply);
      return reply;
    }

    // 3️⃣ Intent: Điều kiện / giấy tờ
    if (intent === 'condition') {
      const rows = await executeQuery(`
        SELECT service_type, notes
        FROM Emergency_Card_Services
        ORDER BY service_id
      `);

      if (rows.length === 0) {
        return `Hiện chưa có thông tin điều kiện hoặc giấy tờ cho dịch vụ khẩn cấp.\nVui lòng gọi hotline 1900 1234 để được hỗ trợ.`;
      }

      const reply = rows.map(r =>
        `- ${r.service_type}: ${r.notes || 'Vui lòng liên hệ ngân hàng để biết chi tiết'}`
      ).join('\n');

      cache.set(cacheKey, reply);
      return `Điều kiện / lưu ý khi sử dụng dịch vụ khẩn cấp:\n${reply}`;
    }

    // 4️⃣ Intent: Eligibility - kiểm tra khả năng khóa thẻ
    if (intent === 'eligibility') {
      const result = await executeQuery(`
        SELECT c.full_name, COUNT(cp.customer_product_id) AS active_cards
        FROM Customers c
        LEFT JOIN Customer_Products cp
          ON c.customer_id = cp.customer_id AND cp.product_type='Card' AND cp.status='Active'
        WHERE LOWER(c.username) = LOWER(@username)
        GROUP BY c.full_name
      `, [{ name: 'username', type: TYPES.NVarChar, value: username.toLowerCase() }]);

      if (result.length === 0) {
        return `Chào bạn! Hệ thống chưa tìm thấy thông tin thẻ của bạn để kiểm tra khả năng khóa thẻ.\nVui lòng liên hệ hotline 1900 1234 để được hỗ trợ.`;
      }

      const { full_name, active_cards } = result[0];
      if ((active_cards || 0) > 0) {
        return `Chào bạn ${full_name || username}! Bạn hiện có ${active_cards} thẻ đang hoạt động và có thể khóa khẩn cấp khi cần.\nBạn muốn khóa thẻ ngay bây giờ không?`;
      } else {
        return `Chào bạn ${full_name || username}! Bạn hiện không có thẻ đang hoạt động để khóa.`;
      }
    }

// 5️⃣ Intent: Emergency - Khóa thẻ khẩn cấp (giả lập)
if (intent === 'emergency') {
  const result = await executeQuery(`
    SELECT c.full_name, COUNT(cp.customer_product_id) AS active_cards
    FROM Customers c
    LEFT JOIN Customer_Products cp
      ON c.customer_id = cp.customer_id 
      AND cp.product_type = 'Card' 
      AND cp.status = 'Active'
    WHERE LOWER(c.username) = LOWER(@username)
    GROUP BY c.full_name
  `, [{ name: 'username', type: TYPES.NVarChar, value: username.toLowerCase() }]);

  if (result.length === 0) {
    return `❗ Hệ thống không tìm thấy thông tin thẻ của bạn.\n📞 Vui lòng gọi ngay tổng đài TV Bank **1900 1234** để được hỗ trợ khẩn cấp.`;
  }

  const { full_name, active_cards } = result[0];

  if ((active_cards || 0) > 0) {
    return `🚨 **Khóa thẻ khẩn cấp (giả lập)** thành công cho bạn ${full_name || username}.\n\n🛡️ Thẻ đang hoạt động của bạn đã được đưa vào trạng thái "Khóa tạm thời".\n📞 Vui lòng liên hệ tổng đài **1900 1234** để hoàn tất xác minh và khóa chính thức.`;
  } else {
    return `⚠️ Bạn hiện không có thẻ đang hoạt động để thực hiện khóa khẩn cấp.\nNếu bạn nghi ngờ bị mất hoặc bị đánh cắp, hãy gọi **1900 1234** để được hỗ trợ ngay.`;
  }
}


  } catch (err) {
    console.error('Lỗi truy xuất dịch vụ khẩn cấp:', err.message);
    return `Chào bạn! Hệ thống gặp lỗi khi tra cứu dịch vụ khẩn cấp.\nVui lòng thử lại hoặc gọi hotline 1900 1234 để được hỗ trợ.`;
  }
} 
 // ======= Kịch bản 7: Thay đổi thông tin cá nhân =======
  if (/(doi thong tin|thay doi thong tin|doi sdt|doi so dien thoai|doi email|doi dia chi|doi mat khau|can doi dia chi|muon doi email|doi thong tin ca nhan)/.test(lowerNoAccent)) {
    scenario = 'personal_info_update';
    console.log('Xử lý kịch bản: Thay đổi thông tin cá nhân');

    const otpData = { step: 'choose_channel' };

    // Đổi số điện thoại
    if (/s[ốo] ?[đd]i[ệe]n tho[aạ]i/.test(lowerNoAccent)) {
      const match = message.match(/(?:s[ốo] ?[đd]i[ệe]n tho[aạ]i)(?: mới)?(?: là|:)?\s*(\d{8,15})/i);
      if (match && match[1]) {
        otpData.type = 'phone_number';
        otpData.newValue = match[1].trim();
        pendingOTP.set(username, otpData);
        return `Bạn muốn đổi số điện thoại thành: ${otpData.newValue}.\nVui lòng chọn cách nhận mã OTP: qua SMS hay Email?`;
      }
    }

    // Đổi email
    if (/email/.test(lowerNoAccent)) {
      const match = message.match(/(?:email)(?: mới)?(?: là|:)?\s*([\w.-]+@[\w.-]+)/i);
      if (match && match[1]) {
        otpData.type = 'email';
        otpData.newValue = match[1].trim();
        pendingOTP.set(username, otpData);
        return `Bạn muốn đổi email thành: ${otpData.newValue}.\nVui lòng chọn cách nhận mã OTP: qua SMS hay Email?`;
      }
    }

    // Đổi địa chỉ
    if (/địa chỉ|dia chi/.test(lowerNoAccent)) {
      const match = message.match(/(?:địa chỉ|dia chi)(?: mới)?(?: là|:)?\s*(.+)/i);
      if (match && match[1]) {
        otpData.type = 'address';
        otpData.newValue = match[1].trim(); // ✅ Lấy từ message gốc, giữ nguyên dấu
        pendingOTP.set(username, otpData);
        return `Bạn muốn đổi địa chỉ thành: ${otpData.newValue}.\nVui lòng chọn cách nhận mã OTP: qua SMS hay Email?`;
      }
    }
return `Bạn có thể thay đổi các thông tin sau:\n- Số điện thoại\n- Email\n- Địa chỉ\nVui lòng nhập theo cú pháp như:\n- Đổi địa chỉ là 123 Nguyễn Du\n- Đổi email là abc@example.com`;
async function createSalesChart(branches, amounts) {
  const config = {
    type: 'bar',
    data: {
      labels: branches,
      datasets: [{
        label: 'Doanh số (VNĐ)',
        data: amounts,
        backgroundColor: 'rgba(54, 162, 235, 0.7)'
      }]
    },
    options: { responsive: false, scales: { y: { beginAtZero: true } } }
  };

  const imageBuffer = await chartJSNodeCanvas.renderToBuffer(config);
  const fileName = `sales_${Date.now()}.png`;
  const filePath = path.join(__dirname, 'public', 'charts', fileName);
  fs.writeFileSync(filePath, imageBuffer);
  return `/charts/${fileName}`;
}

// ====================== Kịch bản 8: Báo cáo doanh số nâng cao ======================
} else if (/(doanh so|bao cao doanh so|top chi nhanh|top phong ban)/.test(lowerCaseMessage)) {
  scenario = 'sales_report';
  console.log('Xử lý kịch bản: Báo cáo doanh số nâng cao');

  const lowerNoAccent = removeDiacritics(message.toLowerCase());
  
  // Tách intent
  let intent = 'summary';
  if (/top/.test(lowerNoAccent)) intent = 'top';
  else if (/\d{1,2}\/\d{1,2}\/\d{4}|hom nay|today/.test(lowerNoAccent)) intent = 'by_date';
  else if (/chi nhanh|phong ban/.test(lowerNoAccent)) intent = 'by_branch';

  // Parse ngày nếu có
  let reportDate = null;
  const dateMatch = message.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dateMatch) {
    const [_, d, m, y] = dateMatch;
    reportDate = `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
  } else if (/hom nay|today/i.test(message)) {
    reportDate = new Date().toISOString().slice(0,10);
  }

  // Lấy dữ liệu DB
  try {
    let sales = [];
    let queryBase = `
      SELECT b.branch_name, d.department_name, sp.total_sales_amount, sp.number_of_transactions, sp.report_date
      FROM Sales_Performance sp
      JOIN Branches b ON sp.branch_id = b.branch_id
      JOIN Departments d ON sp.department_id = d.department_id
    `;

    // 1️⃣ Intent: Top chi nhánh/phòng ban
    if (intent === 'top') {
      const topRows = await executeQuery(`
        ${queryBase}
        WHERE sp.report_date = (SELECT MAX(report_date) FROM Sales_Performance)
        ORDER BY sp.total_sales_amount DESC
      `);

      if (topRows.length === 0) {
        return `Không có dữ liệu doanh số gần nhất để thống kê top.`;
      }

      const top5 = topRows.slice(0,5);
      const reportText = top5.map((s,i) => 
        `${i+1}. Chi nhánh ${s.branch_name} - ${s.department_name}: ${s.total_sales_amount.toLocaleString('vi-VN')} VNĐ (${s.number_of_transactions} GD)`
      ).join('\n');

      // Vẽ biểu đồ
      const branchNames = top5.map(s => s.branch_name);
      const salesAmounts = top5.map(s => parseFloat(s.total_sales_amount));

      const imgUrl = await createSalesChart(branchNames, salesAmounts);

      return `
Báo cáo Top 5 chi nhánh doanh số cao nhất:\n
${reportText.replace(/\n/g,'<br>')}<br>
<img src="${imgUrl}" style="max-width:450px;border:1px solid #ccc;">
      `;
    }

    // 2️⃣ Intent: Báo cáo theo ngày
    if (intent === 'by_date') {
      const rows = await executeQuery(`
        ${queryBase}
        WHERE ${reportDate ? "sp.report_date=@reportDate" : "1=1"}
        ORDER BY sp.total_sales_amount DESC
      `, reportDate ? [{name:'reportDate', type:TYPES.Date, value:reportDate}] : []);

      if (rows.length === 0) {
        return `Không có dữ liệu doanh số cho ngày ${reportDate || 'yêu cầu'}.`;
      }

      const reportText = rows.map(s =>
        `- ${s.branch_name} - ${s.department_name}: ${s.total_sales_amount.toLocaleString('vi-VN')} VNĐ, ${s.number_of_transactions} GD`
      ).join('\n');

      const branchNames = rows.map(s => s.branch_name);
      const salesAmounts = rows.map(s => parseFloat(s.total_sales_amount));

      const imgUrl = await createSalesChart(branchNames, salesAmounts);

      return `
Báo cáo doanh số ngày ${reportDate}:\n
${reportText.replace(/\n/g,'<br>')}<br>
<img src="${imgUrl}" style="max-width:450px;border:1px solid #ccc;">
      `;
    }

    // 3️⃣ Intent: Báo cáo theo chi nhánh / phòng ban
    if (intent === 'by_branch') {
      const branchMatch = message.match(/chi nhánh\s(.+)/i);
      const deptMatch = message.match(/phòng\s(.+)/i);
      const branchKeyword = branchMatch ? branchMatch[1].trim() : '';
      const deptKeyword = deptMatch ? deptMatch[1].trim() : '';

      let whereClause = [];
      let params = [];
      if (branchKeyword) {
        whereClause.push(`b.branch_name LIKE @branch`);
        params.push({name:'branch', type:TYPES.NVarChar, value:`%${branchKeyword}%`});
      }
      if (deptKeyword) {
        whereClause.push(`d.department_name LIKE @dept`);
        params.push({name:'dept', type:TYPES.NVarChar, value:`%${deptKeyword}%`});
      }

      const rows = await executeQuery(`
        ${queryBase}
        ${whereClause.length?'WHERE '+whereClause.join(' AND '):''}
        ORDER BY sp.report_date DESC
      `, params);

      if (rows.length === 0) {
        return `Vui lòng thử lại với chi nhánh hoặc phòng ban khác.`;
      }

      const latestDate = rows[0].report_date.toISOString().slice(0,10);
      const reportText = rows.map(s =>
        `- ${s.branch_name} - ${s.department_name}: ${s.total_sales_amount.toLocaleString('vi-VN')} VNĐ, ${s.number_of_transactions} GD`
      ).join('\n');

      const branchNames = rows.map(s => s.branch_name);
      const salesAmounts = rows.map(s => parseFloat(s.total_sales_amount));

      const imgUrl = await createSalesChart(branchNames, salesAmounts);

      return `
Báo cáo doanh số của ${branchKeyword || deptKeyword} (ngày gần nhất ${latestDate}):\n
${reportText.replace(/\n/g,'<br>')}<br>
<img src="${imgUrl}" style="max-width:450px;border:1px solid #ccc;">
      `;
    }

    // 4️⃣ Mặc định: Tổng quan mới nhất
    const rows = await executeQuery(`
      ${queryBase}
      WHERE sp.report_date = (SELECT MAX(report_date) FROM Sales_Performance)
      ORDER BY sp.total_sales_amount DESC
    `);

    if (rows.length === 0) {
      return `Hiện chưa có dữ liệu báo cáo doanh số.`;
    }

    const reportText = rows.map(s =>
      `- ${s.branch_name} - ${s.department_name}: ${s.total_sales_amount.toLocaleString('vi-VN')} VNĐ, ${s.number_of_transactions} GD`
    ).join('\n');

    const branchNames = rows.map(s => s.branch_name);
    const salesAmounts = rows.map(s => parseFloat(s.total_sales_amount));
    const imgUrl = await createSalesChart(branchNames, salesAmounts);

    return `
Báo cáo doanh số mới nhất:\n
${reportText.replace(/\n/g,'<br>')}<br>
<img src="${imgUrl}" style="max-width:450px;border:1px solid #ccc;">
    `;

  } catch (err) {
    console.error('Lỗi báo cáo doanh số:', err.message);
    return `Chào bạn! Hệ thống gặp lỗi khi tra cứu báo cáo doanh số.`;
  }
// Kịch bản 9  Phân bổ nhân sự nâng cao
 } else if (/(nhan su|phan bo nhan su|ca lam viec|de xuat dao tao|nhan vien vang mat|thong tin nhan vien)/.test(lowerNoAccent)) {
    console.log('Xử lý kịch bản: Phân bổ nhân sự và đề xuất đào tạo');

    // 1️⃣ Xác định intent
    let intent = 'overview';
    let targetDate = new Date().toISOString().split('T')[0]; // Mặc định hôm nay
    let branchName = null;
    let deptName = null;
    let shiftName = null;
    let employeeName = null;

    // Intent: Đề xuất đào tạo
    if (/(de xuat dao tao|nhan vien vang mat)/.test(lowerNoAccent)) {
      intent = 'training_recommendation';
      const dateMatch = lowerNoAccent.match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
      if (dateMatch) {
        const [_, dd, mm, yyyy] = dateMatch;
        const parsedDate = new Date(Date.UTC(yyyy, parseInt(mm) - 1, dd));
        if (isNaN(parsedDate) || parsedDate > new Date()) {
          return `Chào bạn! Ngày ${dd}/${mm}/${yyyy} không hợp lệ hoặc trong tương lai. Vui lòng kiểm tra lại.`;
        }
        targetDate = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
      } else {
        const latestDateQuery = `
          SELECT TOP 1 attendance_date
          FROM Employee_Attendance
          WHERE status = 'Absent'
          ORDER BY attendance_date DESC
        `;
        const latestDateResult = await executeQuery(latestDateQuery);
        if (latestDateResult.length > 0) {
          targetDate = latestDateResult[0].attendance_date.toISOString().split('T')[0];
        }
      }
      shiftName = lowerNoAccent.match(/(ca sang|ca chieu|ca toi|buoi sang|sáng|ca ban sang|ca ngay)/)?.[1];
      if (shiftName) {
        if (shiftName === 'ca sang' || shiftName === 'buoi sang' || shiftName === 'sáng' || shiftName === 'ca ban sang') shiftName = 'sáng';
        else if (shiftName === 'ca chieu') shiftName = 'chiều';
        else if (shiftName === 'ca toi') shiftName = 'tối';
        else if (shiftName === 'ca ngay') shiftName = 'ngày';
      }
      console.log('Parsed for training_recommendation:', { targetDate, shiftName });
    }
    // Intent: Theo ca làm việc
    else if (/(ca lam viec|ca sang|ca chieu|ca toi|buoi sang|sáng)/.test(lowerNoAccent)) {
      intent = 'by_shift';
      shiftName = lowerNoAccent.match(/(ca sang|ca chieu|ca toi|buoi sang|sáng|ca ban sang|ca ngay)/)?.[1] || 'sáng';
      if (shiftName === 'ca sang' || shiftName === 'buoi sang' || shiftName === 'sáng' || shiftName === 'ca ban sang') shiftName = 'sáng';
      else if (shiftName === 'ca chieu') shiftName = 'chiều';
      else if (shiftName === 'ca toi') shiftName = 'tối';
      else if (shiftName === 'ca hanh chinh') shiftName = 'hành chính';
      const dateMatch = lowerNoAccent.match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
      if (dateMatch) {
        const [_, dd, mm, yyyy] = dateMatch;
        const parsedDate = new Date(Date.UTC(yyyy, parseInt(mm) - 1, dd));
        if (isNaN(parsedDate) || parsedDate > new Date()) {
          return `Chào bạn! Ngày ${dd}/${mm}/${yyyy} không hợp lệ hoặc trong tương lai. Vui lòng kiểm tra lại.`;
        }
        targetDate = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
      }
      console.log('Parsed for by_shift:', { targetDate, shiftName });
    }
    // Intent: Theo chi nhánh/phòng ban
    else if (/(chi nhanh|phong ban)/.test(lowerNoAccent)) {
      intent = 'by_branch_dept';
      branchName = lowerNoAccent.match(/chi nhanh ([a-z0-9\s]+)/)?.[1]?.trim();
      if (branchName === 'da nang') branchName = 'Đà Nẵng';
      deptName = lowerNoAccent.match(/phong ban ([a-z0-9\s]+)/)?.[1]?.trim();
      const dateMatch = lowerNoAccent.match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
      if (dateMatch) {
        const [_, dd, mm, yyyy] = dateMatch;
        const parsedDate = new Date(Date.UTC(yyyy, parseInt(mm) - 1, dd));
        if (isNaN(parsedDate) || parsedDate > new Date()) {
          return `Chào bạn! Ngày ${dd}/${mm}/${yyyy} không hợp lệ hoặc trong tương lai. Vui lòng kiểm tra lại.`;
        }
        targetDate = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
      }
      console.log('Parsed for by_branch_dept:', { targetDate, branchName, deptName });
    }
    // Intent: Theo ngày cụ thể
    else if (/(hom nay|hom qua|\d{1,2}\/\d{1,2}\/\d{4})/.test(lowerNoAccent)) {
      intent = 'by_date';
      if (/hom qua/.test(lowerNoAccent)) {
        const d = new Date();
        d.setDate(d.getDate() - 1);
        targetDate = d.toISOString().split('T')[0];
      } else if (/\d{1,2}\/\d{1,2}\/\d{4}/.test(lowerNoAccent)) {
        const match = lowerNoAccent.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
        if (match) {
          const [_, dd, mm, yyyy] = match;
          const parsedDate = new Date(Date.UTC(yyyy, parseInt(mm) - 1, dd));
          if (isNaN(parsedDate) || parsedDate > new Date()) {
            return `Chào bạn! Ngày ${dd}/${mm}/${yyyy} không hợp lệ hoặc trong tương lai. Vui lòng kiểm tra lại.`;
          }
          targetDate = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
        }
      }
      console.log('Parsed for by_date:', { targetDate });
    }
    // Intent: Thông tin nhân viên cụ thể
    else if (/(thong tin nhan vien)/.test(lowerNoAccent)) {
      intent = 'employee_info';
      const employeeMatch = message.match(/nhan vien\s+([\p{L}\s]+)/u);
      if (employeeMatch) {
        employeeName = employeeMatch[1].trim();
      }
      const dateMatch = lowerNoAccent.match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
      if (dateMatch) {
        const [_, dd, mm, yyyy] = dateMatch;
        const parsedDate = new Date(Date.UTC(yyyy, parseInt(mm) - 1, dd));
        if (isNaN(parsedDate) || parsedDate > new Date()) {
          return `Chào bạn! Ngày ${dd}/${mm}/${yyyy} không hợp lệ hoặc trong tương lai. Vui lòng kiểm tra lại.`;
        }
        targetDate = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
      }
      console.log('Parsed for employee_info:', { targetDate, employeeName });
    }

    const cacheKey = `employee_attendance_${intent}_${username}_${targetDate}_${branchName || ''}_${deptName || ''}_${shiftName || ''}_${employeeName || ''}`;
    const cachedData = cache.get(cacheKey);
    if (cachedData && intent !== 'by_date') {
      console.log('Lấy dữ liệu từ cache:', cacheKey);
      return cachedData;
    }

    try {
      
      // Intent: Tổng quan nhân sự
      if (intent === 'overview') {
        const overviewQuery = `
          SELECT 
            COUNT(DISTINCT ea.employee_id) AS total_employees,
            SUM(CASE WHEN ea.status = 'Present' THEN 1 ELSE 0 END) AS present_count,
            SUM(CASE WHEN ea.status = 'Absent' THEN 1 ELSE 0 END) AS absent_count,
            s.shift_name,
            COUNT(DISTINCT CASE WHEN ea.status = 'Present' THEN ea.employee_id END) AS shift_count
          FROM Employee_Attendance ea
          JOIN Shifts s ON ea.shift_id = s.shift_id
          WHERE ea.attendance_date = @targetDate
          GROUP BY s.shift_name
        `;
        console.log('Params for overviewQuery:', [{ name: 'targetDate', type: TYPES.Date, value: targetDate }]);
        const overview = await executeQuery(overviewQuery, [
          { name: 'targetDate', type: TYPES.Date, value: targetDate }
        ]);
        console.log('Kết quả truy vấn overview:', overview);

        if (overview.length === 0) {
          return `Chào bạn! Không có dữ liệu phân bổ nhân sự cho ngày ${targetDate}. Vui lòng kiểm tra lại hoặc liên hệ tổng đài TV Bank 1800-1234.`;
        }

        const total = overview[0].total_employees || 0;
        const present = overview[0].present_count || 0;
        const absent = overview[0].absent_count || 0;
        const shiftBreakdown = overview.map(s => 
          `- Ca ${s.shift_name}: ${s.shift_count} nhân viên`
        ).join('<br>');

        const reply = `Tình hình nhân sự ngày ${targetDate}:<br>` +
          `- Tổng số nhân viên: ${total}<br>` +
          `- Đang làm việc: ${present}<br>` +
          `- Vắng mặt: ${absent}<br>` +
          `Phân bổ theo ca:<br>${shiftBreakdown}<br><br>` +
          `Bạn muốn xem chi tiết theo ca hoặc chi nhánh không?`;

        cache.set(cacheKey, reply);
        return reply;
      }

      // Intent: Theo ca làm việc
      if (intent === 'by_shift') {
        if (!shiftName) {
          return `Vui lòng cung cấp ca làm việc (ví dụ: "Nhân sự ca sáng 30/07/2025").`;
        }
        let filter = ' AND LOWER(s.shift_name) LIKE @shiftName';
        let params = [
          { name: 'targetDate', type: TYPES.Date, value: targetDate },
          { name: 'shiftName', type: TYPES.NVarChar, value: `%${shiftName}%` }
        ];

        console.log('Params for shiftCheck:', [{ name: 'shiftName', type: TYPES.NVarChar, value: `%${shiftName}%` }]);
        const shiftCheck = await executeQuery(
          `SELECT shift_name FROM Shifts WHERE LOWER(shift_name) LIKE @shiftName`,
          [{ name: 'shiftName', type: TYPES.NVarChar, value: `%${shiftName}%` }]
        );
        console.log('Kết quả truy vấn shiftCheck:', shiftCheck);

        if (shiftCheck.length === 0) {
          return `Chào bạn! Ca ${shiftName} không tồn tại. Vui lòng kiểm tra lại hoặc liên hệ tổng đài TV Bank 1800-1234.`;
        }

        console.log('Params for shiftQuery:', params);
        const shiftQuery = `
          SELECT e.employee_id, e.first_name, e.last_name, s.shift_name, ea.status, ea.check_in_time, ea.check_out_time
          FROM Employee_Attendance ea
          JOIN Employees e ON ea.employee_id = e.employee_id
          JOIN Shifts s ON ea.shift_id = s.shift_id
          WHERE ea.attendance_date = @targetDate ${filter}
          ORDER BY s.shift_name, e.first_name
        `;
        const shifts = await executeQuery(shiftQuery, params);
        console.log('Kết quả truy vấn shifts:', shifts);

        if (shifts.length === 0) {
          return `Chào bạn! Không có dữ liệu nhân sự cho ca ${shiftName} ngày ${targetDate}. Có thể ca hoặc ngày chưa đúng. Vui lòng kiểm tra lại hoặc liên hệ tổng đài TV Bank 1800-1234.`;
        }

        let reply = `Nhân sự ca ${shiftName} ngày ${targetDate}:<br>` +
          shifts.map(s => {
            const checkIn = s.check_in_time 
              ? new Date(s.check_in_time).toLocaleString('vi-VN', { 
                  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' 
                }) 
              : 'Chưa có';
            const checkOut = s.check_out_time 
              ? new Date(s.check_out_time).toLocaleString('vi-VN', { 
                  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' 
                }) 
              : 'Chưa có';
            return `- ${s.first_name} ${s.last_name}: ${s.status}, Check-in: ${checkIn}, Check-out: ${checkOut}`;
          }).join('<br>') +
          `<br><br>Một số nhân viên vắng mặt? Gõ "Đề xuất đào tạo cho nhân viên vắng mặt ca ${shiftName} ${targetDate}" để xem thêm.`;

        if (shifts.some(s => s.status === 'Absent')) {
          const absentIds = shifts
            .filter(s => s.status === 'Absent' && s.employee_id)
            .map(s => s.employee_id);
          if (absentIds.length > 0) {
            const trainingQuery = `
              SELECT e.first_name, e.last_name, tp.program_name
              FROM AI_Training_Recommendations atr
              JOIN Employees e ON atr.employee_id = e.employee_id
              JOIN Training_Programs tp ON atr.program_id = tp.program_id
              WHERE e.employee_id IN (${absentIds.join(',')})
            `;
            console.log('Truy vấn trainingQuery:', trainingQuery);
            const trainings = await executeQuery(trainingQuery);
            console.log('Kết quả truy vấn trainings:', trainings);
            if (trainings.length > 0) {
              reply += `<br><br>Đề xuất đào tạo cho nhân viên vắng mặt:<br>` +
                trainings.map(t => `- ${t.first_name} ${t.last_name}: ${t.program_name}`).join('<br>');
            } else {
              reply += `<br><br>Hiện tại không có đề xuất đào tạo cho nhân viên vắng mặt vào ngày ${targetDate}.`;
            }
          }
        }

        cache.set(cacheKey, reply);
        return reply;
      }

      // Intent: Theo chi nhánh/phòng ban
      if (intent === 'by_branch_dept') {
        let filter = '';
        let params = [{ name: 'targetDate', type: TYPES.Date, value: targetDate }];
        if (branchName) {
          filter += ' AND LOWER(b.branch_name) LIKE @branchName';
          params.push({ name: 'branchName', type: TYPES.NVarChar, value: `%${branchName}%` });
        }
        if (deptName) {
          filter += ' AND LOWER(d.department_name) LIKE @deptName';
          params.push({ name: 'deptName', type: TYPES.NVarChar, value: `%${deptName}%` });
        }

        console.log('Params for branchQuery:', params);
        const branchQuery = `
          SELECT e.employee_id, e.first_name, e.last_name, s.shift_name, ea.status, b.branch_name, d.department_name
          FROM Employee_Attendance ea
          JOIN Employees e ON ea.employee_id = e.employee_id
          JOIN Shifts s ON ea.shift_id = s.shift_id
          JOIN Departments d ON e.department_id = d.department_id
          JOIN Branches b ON e.branch_id = b.branch_id
          WHERE ea.attendance_date = @targetDate ${filter}
          ORDER BY b.branch_name, d.department_name, s.shift_name
        `;
        const branches = await executeQuery(branchQuery, params);
        console.log('Kết quả truy vấn branches:', branches);

        if (branches.length === 0) {
          return `Chào bạn! Không có dữ liệu nhân sự cho ${branchName || deptName || 'chi nhánh/phòng ban'} ngày ${targetDate}. Vui lòng kiểm tra lại hoặc liên hệ tổng đài TV Bank 1800-1234.`;
        }

        const reply = `Nhân sự ${branchName || deptName || 'theo chi nhánh/phòng ban'} ngày ${targetDate}:<br>` +
          branches.map(b => 
            `- ${b.first_name} ${b.last_name}: ${b.branch_name} - ${b.department_name}, Ca ${b.shift_name}, Trạng thái: ${b.status}`
          ).join('<br>') +
          `<br><br>Một số nhân viên vắng mặt? Gõ "Đề xuất đào tạo cho nhân viên vắng mặt" để xem thêm.`;

        if (branches.some(b => b.status === 'Absent')) {
          const absentIds = branches.filter(b => b.status === 'Absent').map(b => b.employee_id);
          const trainingQuery = `
            SELECT e.first_name, e.last_name, tp.program_name
            FROM AI_Training_Recommendations atr
            JOIN Employees e ON atr.employee_id = e.employee_id
            JOIN Training_Programs tp ON atr.program_id = tp.program_id
            WHERE e.employee_id IN (${absentIds.join(',')})
          `;
          console.log('Truy vấn trainingQuery:', trainingQuery);
          const trainings = await executeQuery(trainingQuery);
          console.log('Kết quả truy vấn trainings:', trainings);
          if (trainings.length > 0) {
            reply += `<br><br>Đề xuất đào tạo cho nhân viên vắng mặt:<br>` +
              trainings.map(t => `- ${t.first_name} ${t.last_name}: ${t.program_name}`).join('<br>');
          } else {
            reply += `<br><br>Hiện tại không có đề xuất đào tạo cho nhân viên vắng mặt vào ngày ${targetDate}.`;
          }
        }

        cache.set(cacheKey, reply);
        return reply;
      }

      // Intent: Theo ngày cụ thể
      if (intent === 'by_date') {
        const dateQuery = `
          SELECT 
            COUNT(DISTINCT ea.employee_id) AS total_employees,
            SUM(CASE WHEN ea.status = 'Present' THEN 1 ELSE 0 END) AS present_count,
            SUM(CASE WHEN ea.status = 'Absent' THEN 1 ELSE 0 END) AS absent_count
          FROM Employee_Attendance ea
          WHERE ea.attendance_date = @targetDate
        `;
        console.log('Params for dateQuery:', [{ name: 'targetDate', type: TYPES.Date, value: targetDate }]);
        const dateData = await executeQuery(dateQuery, [
          { name: 'targetDate', type: TYPES.Date, value: targetDate }
        ]);
        console.log('Kết quả truy vấn dateData:', dateData);

        if (dateData.length === 0) {
          return `Chào bạn! Không có dữ liệu nhân sự cho ngày ${targetDate}. Vui lòng kiểm tra lại hoặc liên hệ tổng đài TV Bank 1800-1234.`;
        }

        const { total_employees, present_count, absent_count } = dateData[0];
        const reply = `Tình hình nhân sự ngày ${targetDate}:<br>` +
          `- Tổng số nhân viên: ${total_employees || 0}<br>` +
          `- Đang làm việc: ${present_count || 0}<br>` +
          `- Vắng mặt: ${absent_count || 0}<br><br>` +
          `Bạn muốn xem chi tiết theo ca hoặc chi nhánh không?`;

        cache.set(cacheKey, reply);
        return reply;
      }

      // Intent: Thông tin nhân viên cụ thể
if (intent === 'employee_info') {
  if (!employeeName || !targetDate) {
    return `Vui lòng cung cấp đầy đủ tên nhân viên và ngày (ví dụ: "Thông tin nhân viên Lý Văn Bình ngày 30/07/2025").`;
  }

  const params = [
    { name: 'targetDate', type: TYPES.Date, value: targetDate },
    { name: 'employeeName', type: TYPES.NVarChar, value: `%${employeeName}%` }
  ];

  console.log('Params for employeeQuery:', params);
  const employeeQuery = `
    SELECT e.first_name, e.last_name, s.shift_name, ea.status, ea.check_in_time, ea.check_out_time
    FROM Employee_Attendance ea
    JOIN Employees e ON ea.employee_id = e.employee_id
    JOIN Shifts s ON ea.shift_id = s.shift_id
    WHERE ea.attendance_date = @targetDate AND (LOWER(e.first_name + ' ' + e.last_name) LIKE @employeeName)
  `;
  const employees = await executeQuery(employeeQuery, params);
  console.log('Kết quả truy vấn employeeQuery:', employees);

  if (employees.length === 0) {
    return `Không tìm thấy thông tin cho nhân viên ${employeeName} vào ngày ${targetDate}.`;
  }

  let reply = `Thông tin nhân viên ${employeeName} ngày ${targetDate}:<br>`;
  reply += employees.map(e => {
    const checkIn = e.check_in_time 
      ? new Date(e.check_in_time).toLocaleString('vi-VN', { 
          day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' 
        }) 
      : 'Chưa có';
    const checkOut = e.check_out_time 
      ? new Date(e.check_out_time).toLocaleString('vi-VN', { 
          day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' 
        }) 
      : 'Chưa có';
    return `- Ca ${e.shift_name}: ${e.status}, Check-in: ${checkIn}, Check-out: ${checkOut}`;
  }).join('<br>');

  cache.set(cacheKey, reply);
  return reply;
}
    } catch (err) {
      console.error('Lỗi truy xuất phân bổ nhân sự:', err.message);
      return `Chào bạn! Hệ thống gặp lỗi khi tra cứu phân bổ nhân sự. Vui lòng thử lại hoặc liên hệ tổng đài TV Bank 1800-1234.`;
    }
  
// ================== KỊCH BẢN 10: Báo cáo hợp đồng rủi ro cao ==================
} else if (
  /(hop dong rui ro|bao cao rui ro cao|hop dong rui ro cao|nguyen nhan.*rui ro|top \d+.*nguyen nhan|giai phap.*rui ro|de xuat.*giai phap|giam.*rui ro)/.test(lowerNoAccent)
) {
  scenario = 'high_risk_contracts';
  console.log('🟩 Kịch bản 10: Báo cáo hợp đồng rủi ro cao');

  // 1️⃣ Xác định intent
  let intent = 'list';
  let branchName = null;
  let deptName = null;
  let targetDate = null;

  if (/(nguyen nhan.*rui ro|top \d+.*nguyen nhan|vi sao rui ro)/.test(lowerNoAccent)) {
    intent = 'top_risk_sources';
  } else if (/giai phap|de xuat/.test(lowerNoAccent)) {
    intent = 'risk_solution';
  } else {
    branchName = lowerNoAccent.match(/chi nhanh ([\p{L}\s]+)/u)?.[1]?.trim() || null;
    deptName = lowerNoAccent.match(/phong ([\p{L}\s]+)/u)?.[1]?.trim() || null;

    const dateMatch = message.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (dateMatch) {
      const [_, dd, mm, yyyy] = dateMatch;
      targetDate = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
    }
  }

  console.log('➡️ intent:', intent);
  console.log('➡️ Tham số lọc:', { branchName, deptName, targetDate });

  try {
    // 2️⃣ Truy vấn Top 5 nguyên nhân rủi ro cao nhất
    if (intent === 'top_risk_sources') {
      console.log('✅ Truy vấn top 5 nguyên nhân rủi ro...');
      const query = `
        SELECT TOP 5 risk_source, COUNT(*) AS so_luong
        FROM Applications
        WHERE risk_level = N'Cao'
        GROUP BY risk_source
        ORDER BY so_luong DESC;
      `;
      const result = await executeQuery(query);
      console.log('📊 Kết quả top 5:', result);

      if (result.length === 0) return `Chưa có dữ liệu nguyên nhân rủi ro cao.`;

      return `📊 Top 5 nguyên nhân rủi ro cao nhất:\n\n` +
        result.map((r, i) =>
          `#${i + 1}: ${r.risk_source} — ${r.so_luong} hợp đồng`
        ).join('\n') +
        `\n\n📌 Bạn có muốn mình đề xuất giải pháp giảm rủi ro dựa trên nguyên nhân chính không?`;
    }

    // 3️⃣ Trả về đề xuất giảm rủi ro
    if (intent === 'risk_solution') {
      return `🛠️ Đề xuất giải pháp giảm rủi ro:\n
- 🔄 Cơ cấu lại kỳ hạn trả nợ cho khách hàng trả chậm\n
- 🛡️ Yêu cầu bổ sung tài sản đảm bảo với KH thu nhập không ổn định\n
- ⏰ Theo dõi và cảnh báo sớm khách hàng có điểm rủi ro >80\n
- 💼 Áp dụng bảo hiểm khoản vay để giảm rủi ro tín dụng`;
    }

    // 4️⃣ Truy vấn danh sách hợp đồng rủi ro cao
    if (intent === 'list') {
      const query = `
        SELECT DISTINCT a.application_id,
               c.full_name AS customer_name,
               b.branch_name,
               d.department_name,
               a.risk_score,
               a.risk_source,
               FORMAT(a.submission_date, 'dd/MM/yyyy') AS submission_date
        FROM Applications a
        JOIN Customers c ON a.customer_id = c.customer_id
        JOIN Branches b ON a.branch_id = b.branch_id
        JOIN Departments d ON a.department_id = d.department_id
        WHERE a.risk_level = N'Cao'
          AND (@branchName IS NULL OR b.branch_name COLLATE Latin1_General_CI_AI LIKE @branchName)
          AND (@deptName IS NULL OR d.department_name COLLATE Latin1_General_CI_AI LIKE @deptName)
          AND (@targetDate IS NULL OR CAST(a.submission_date AS DATE) = @targetDate)
        ORDER BY a.risk_score DESC;
      `;

      const params = [
        { name: 'branchName', type: TYPES.NVarChar, value: branchName ? `%${branchName.toLowerCase()}%` : null },
        { name: 'deptName', type: TYPES.NVarChar, value: deptName ? `%${deptName.toLowerCase()}%` : null },
        { name: 'targetDate', type: TYPES.Date, value: targetDate || null }
      ];

      const result = await executeQuery(query, params);
      console.log('📥 Kết quả truy vấn rủi ro:', result);

      if (result.length === 0) {
        return `Chào bạn! Không có hợp đồng rủi ro cao theo yêu cầu.`;
      }

      const reply = `📋 Danh sách hợp đồng rủi ro cao:\n\n` +
        result.slice(0, 5).map((r, i) =>
          `------------------\n` +
          `📄 Hợp đồng #${i + 1}\n` +
          `👤 Khách hàng: ${r.customer_name}\n` +
          `🏢 Chi nhánh: ${r.branch_name}\n` +
          `📂 Phòng ban: ${r.department_name}\n` +
          `⚠️ Điểm rủi ro: ${r.risk_score}\n` +
          `🧾 Nguyên nhân: ${r.risk_source}\n` +
          `📅 Ngày nộp: ${r.submission_date}`
        ).join('\n\n') +
        `\n\n📌 Bạn muốn xem "Top 5 nguyên nhân rủi ro cao nhất" hoặc "Đề xuất giải pháp giảm rủi ro" không?`;

      return reply;
    }

    // 5️⃣ Nếu không khớp intent, fallback xử lý
    console.log('⚠️ Không xác định được intent cụ thể. Cho phép fallback.');
    
  } catch (err) {
    console.error('❌ Lỗi trong kịch bản rủi ro cao:', err.message);
    return `Chào bạn! Hệ thống gặp lỗi khi tra cứu báo cáo rủi ro cao.`;
  }

// ================== KỊCH BẢN 11: Đề xuất đào tạo và đánh giá nhân viên ==================
} else if (/(de xuat.*dao tao|dao tao.*nhan vien|ky nang.*can.*cai thien|danh gia.*nhan vien|nhan vien.*can.*dao tao|hieu suat.*nhan vien|nhan vien.*xuat sac|nhan vien.*yeu kem|nhan vien vang mat)/.test(lowerNoAccent)) {
  console.log('🟩 Kịch bản 11: Đề xuất đào tạo & đánh giá nhân viên');
  scenario = 'training_evaluation';

  let intent = 'training_recommendation';
  let departmentName = null;
  let position = null;
  let targetDate = null;
  let shiftName = null;

  // 1️⃣ Phân tích ý định (intent)
  const dateMatch = lowerNoAccent.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dateMatch) {
    const [_, dd, mm, yyyy] = dateMatch;
    targetDate = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
    intent = 'performance_by_date';
  } else if (/(xuat sac|tot|can cai thien|hieu suat|danh gia)/.test(lowerNoAccent)) {
    intent = 'performance_summary';
  } else if (/(nhan vien vang mat|de xuat dao tao)/.test(lowerNoAccent)) {
    intent = 'training_by_date';
  }

  departmentName = lowerNoAccent.match(/(?:phong ban|phong) ([\w\s]+)/)?.[1]?.trim();
  position = lowerNoAccent.match(/(?:chuc vu|vi tri) ([\w\s]+)/)?.[1]?.trim();
  shiftName = lowerNoAccent.match(/(ca sang|buoi sang|sang|ca chieu|chieu|toi|ca toi|ca ngay)/)?.[1]?.trim();
  if (shiftName?.includes('sang')) shiftName = 'sáng';
  else if (shiftName?.includes('chieu')) shiftName = 'chiều';
  else if (shiftName?.includes('toi')) shiftName = 'tối';
  else if (shiftName?.includes('ngay')) shiftName = 'ngày';

  const cacheKey = `scenario11_${intent}_${username}_${targetDate || 'none'}_${shiftName || 'none'}_${departmentName || 'all'}_${position || 'all'}`;
  const cached = cache.get(cacheKey);
  if (cached) {
    console.log('Trả về kết quả từ cache');
    return cached;
  }

  try {
    // 2️⃣ Đề xuất đào tạo theo ngày & ca
    if (intent === 'training_by_date') {
      if (!targetDate || !shiftName) {
        return `❗ Vui lòng cung cấp ngày và ca làm việc. Ví dụ: "Đề xuất đào tạo ca sáng 01/08/2025"`;
      }

      const absentQuery = `
        SELECT e.employee_id, e.first_name + ' ' + e.last_name AS full_name
        FROM Employee_Attendance ea
        JOIN Employees e ON ea.employee_id = e.employee_id
        JOIN Shifts s ON ea.shift_id = s.shift_id
        WHERE ea.attendance_date = @date
          AND ea.status = 'Absent'
          AND LOWER(s.shift_name) LIKE @shift
      `;

      const absentEmployees = await executeQuery(absentQuery, [
        { name: 'date', type: TYPES.Date, value: targetDate },
        { name: 'shift', type: TYPES.NVarChar, value: `%${shiftName.toLowerCase()}%` }
      ]);

      if (!absentEmployees || absentEmployees.length === 0) {
        return `✅ Không có nhân viên vắng mặt ca ${shiftName} ngày ${targetDate}.`;
      }

      const ids = absentEmployees.map(e => e.employee_id);
      const trainingQuery = `
        SELECT e.first_name + ' ' + e.last_name AS full_name, tp.program_name
        FROM AI_Training_Recommendations atr
        JOIN Employees e ON atr.employee_id = e.employee_id
        JOIN Training_Programs tp ON atr.program_id = tp.program_id
        WHERE e.employee_id IN (${ids.join(',')})
      `;

      const trainings = await executeQuery(trainingQuery);

      let reply = `📘 **Đề xuất đào tạo cho nhân viên vắng mặt** ca **${shiftName}** ngày **${targetDate}**:\n\n`;
      if (trainings.length > 0) {
        trainings.forEach((t, i) => {
          reply += `${i + 1}. ${t.full_name}: ${t.program_name}\n`;
        });
      } else {
        reply += `Hiện chưa có đề xuất cụ thể từ hệ thống AI.`;
      }

      cache.set(cacheKey, reply);
      return reply;
    }

    // 3️⃣ Đánh giá hiệu suất tháng
    if (intent === 'performance_summary') {
      const perfQuery = `
        SELECT 
          e.first_name + ' ' + e.last_name AS full_name,
          e.position,
          d.department_name,
          COUNT(CASE WHEN ea.status = 'Absent' THEN 1 END) AS absent_days,
          COUNT(CASE WHEN ea.status = 'Present' THEN 1 END) AS present_days,
          AVG(CAST(ISNULL(es.proficiency_level, 3) AS FLOAT)) AS avg_skill
        FROM Employees e
        JOIN Departments d ON e.department_id = d.department_id
        LEFT JOIN Employee_Attendance ea ON ea.employee_id = e.employee_id AND ea.attendance_date >= DATEADD(month, -1, GETDATE())
        LEFT JOIN Employee_Skills es ON es.employee_id = e.employee_id
        WHERE e.status = 'Active'
        ${departmentName ? 'AND LOWER(d.department_name) LIKE @dept COLLATE Latin1_General_CI_AI' : ''}
        ${position ? 'AND LOWER(e.position) LIKE @pos COLLATE Latin1_General_CI_AI' : ''}
        GROUP BY e.first_name, e.last_name, e.position, d.department_name
      `;

      const params = [];
      if (departmentName) params.push({ name: 'dept', type: TYPES.NVarChar, value: `%${departmentName.toLowerCase()}%` });
      if (position) params.push({ name: 'pos', type: TYPES.NVarChar, value: `%${position.toLowerCase()}%` });

      const employees = await executeQuery(perfQuery, params);
      if (!employees || employees.length === 0) {
        return `📊 Không có dữ liệu đánh giá nhân viên tháng này.`;
      }

      const excellent = employees.filter(e => e.avg_skill >= 4 && e.absent_days <= 2);
      const good = employees.filter(e => e.avg_skill >= 3 && e.avg_skill < 4 && e.absent_days <= 5);
      const needsImprovement = employees.filter(e => e.avg_skill < 3 || e.absent_days > 5);

      let response = `📊 **ĐÁNH GIÁ NHÂN VIÊN THÁNG HIỆN TẠI**\n\n`;

      if (excellent.length > 0) {
        response += `🌟 **XUẤT SẮC** (${excellent.length}):\n`;
        excellent.forEach((e, i) => {
          response += `${i + 1}. **${e.full_name}** (${e.position})\n   📍 ${e.department_name}\n   ⭐ Kỹ năng: ${e.avg_skill.toFixed(1)}/5 | Vắng: ${e.absent_days} ngày\n\n`;
        });
      }

      if (good.length > 0) {
        response += `✅ **TỐT** (${good.length}):\n`;
        good.forEach((e, i) => {
          response += `${i + 1}. **${e.full_name}** (${e.position})\n   📍 ${e.department_name}\n   👍 Kỹ năng: ${e.avg_skill.toFixed(1)}/5 | Vắng: ${e.absent_days} ngày\n\n`;
        });
      }

      if (needsImprovement.length > 0) {
        response += `⚠️ **CẦN CẢI THIỆN** (${needsImprovement.length}):\n`;
        needsImprovement.forEach((e, i) => {
          response += `${i + 1}. **${e.full_name}** (${e.position})\n   📍 ${e.department_name}\n   📉 Kỹ năng: ${e.avg_skill.toFixed(1)}/5 | Vắng: ${e.absent_days} ngày\n\n`;
        });
      }

      response += `📈 **Tổng cộng:** ${employees.length} nhân viên được đánh giá.`;

      cache.set(cacheKey, response);
      return response;
    }

  } catch (err) {
    console.error('❌ Lỗi Kịch bản 11:', err.message);
    return `❗ Đã xảy ra lỗi khi xử lý. Chi tiết: ${err.message}`;
  }

// ================== KỊCH BẢN 12: Tra cứu thông tin khách hàng 360 độ ==================  
} else if (/(thong tin.*khach hang|khach hang.*360|tim.*khach hang|tra cuu.*khach hang|thong tin.*tong quan.*khach hang|khach hang.*thong tin)/.test(lowerNoAccent)) {
  console.log('🟩 Kịch bản 12: Tra cứu thông tin khách hàng 360 độ');
  scenario = 'customer_360';

  let customerName = null;
  let customerId = null;
  let phoneNumber = null;

  // ID
  const idMatch = message.match(/(?:id|ma)\s*(\d+)/i);
  if (idMatch) customerId = parseInt(idMatch[1]);

  // SĐT
  const phoneMatch = message.match(/(\d{10,11})/);
  if (phoneMatch && !customerId) phoneNumber = phoneMatch[1];

  // Tên khách hàng
  if (!customerId && !phoneNumber) {
    const rawNameMatch = message.match(/(?:khách hàng|thông tin|tra cứu|tìm|tên)\s+([\p{L}\s]+)/iu);
    if (rawNameMatch && rawNameMatch[1]) {
      customerName = rawNameMatch[1]
        .replace(/\b(thông tin|tra cứu|khách hàng|360|độ)\b/gi, '')
        .replace(/[^\p{L}\s]/gu, '')  // loại ký tự đặc biệt
        .trim();
    }
  }

  console.log(`Search params - ID: ${customerId}, Phone: ${phoneNumber}, Name: ${customerName}`);

  if (!customerName && !customerId && !phoneNumber) {
    return `❗ **Thiếu thông tin tìm kiếm**\n\n🔍 Vui lòng cung cấp một trong các thông tin sau:\n• **Tên khách hàng:** "Thông tin khách hàng Nguyễn Văn A"\n• **ID khách hàng:** "Khách hàng ID 12345"\n• **Số điện thoại:** "Tra cứu khách hàng 0987654321"\n\n💡 *Ví dụ: "Thông tin khách hàng Lê Thị B"*`;
  }

  const cacheKey = `scenario12_${customerName || customerId || phoneNumber}_${username}`;
  const cached = cache.get(cacheKey);
  if (cached) {
    console.log('Trả về kết quả từ cache');
    return cached;
  }

  try {
    let customerQuery = `
      SELECT TOP 1 
        customer_id, full_name, date_of_birth, id_number, 
        phone_number, email, address, customer_segment, onboarding_date
      FROM Customers 
      WHERE 1=1
    `;
    const customerParams = [];

    if (customerId) {
      customerQuery += ` AND customer_id = @customerId`;
      customerParams.push({ name: 'customerId', type: TYPES.BigInt, value: customerId });
    } else if (phoneNumber) {
      customerQuery += ` AND phone_number LIKE @phone`;
      customerParams.push({ name: 'phone', type: TYPES.NVarChar, value: `%${phoneNumber}%` });
    } else if (customerName) {
      customerQuery += ` AND LOWER(full_name) COLLATE Latin1_General_CI_AI LIKE @name`;
      customerParams.push({ name: 'name', type: TYPES.NVarChar, value: `%${customerName.toLowerCase()}%` });
    }

    console.log('Executing customer query...');
    const customerInfo = await executeQuery(customerQuery, customerParams);
    console.log('Customer results:', customerInfo?.length || 0);

    if (!customerInfo || customerInfo.length === 0) {
      return `❗ **Không tìm thấy khách hàng**\n\n🔍 Không tìm thấy khách hàng với thông tin: **${customerName || customerId || phoneNumber}**\n\n💡 *Vui lòng kiểm tra lại thông tin và thử lại.*`;
    }

    const customer = customerInfo[0];
    const foundCustomerId = customer.customer_id;

    // Truy vấn các phần còn lại tương tự (Accounts, Transactions, Products, Credit Scores, Alerts)...

    // Format lại kết quả như cũ
    let response = `👤 **THÔNG TIN KHÁCH HÀNG 360°**\n\n`;
    response += `**🏷️ THÔNG TIN CƠ BẢN**\n`;
    response += `• **Họ tên:** ${customer.full_name}\n`;
    response += `• **ID:** ${customer.customer_id}\n`;
    response += `• **SĐT:** ${customer.phone_number || 'Chưa cập nhật'}\n`;
    response += `• **Email:** ${customer.email || 'Chưa cập nhật'}\n`;
    response += `• **Phân khúc:** ${customer.customer_segment || 'Thông thường'}\n`;
    response += `• **Ngày tham gia:** ${customer.onboarding_date ? new Date(customer.onboarding_date).toLocaleDateString('vi-VN') : 'Chưa rõ'}\n\n`;

    // Sau đó nối các phần về tài khoản, giao dịch, sản phẩm, điểm tín dụng, cảnh báo, nhận xét tổng quan...

    cache.set(cacheKey, response);
    return response;

  } catch (err) {
    console.error('❌ Lỗi Kịch bản 12:', err.message);
    return `❗ **Lỗi hệ thống**\n\nKhông thể tra cứu thông tin khách hàng.\n\n**Chi tiết lỗi:** ${err.message}\n\n💡 *Vui lòng thử lại hoặc liên hệ bộ phận IT.*`;
  }
// ================== KỊCH BẢN 13: Tra cứu hồ sơ tồn đọng ==================
} else if (/(ho so ton dong|ton dong|ho so cho duyet|ho so chua xu ly)/.test(lowerNoAccent)) {
  console.log('📂 Kịch bản 13: Tra cứu hồ sơ tồn đọng');
  scenario = 'pending_applications';

  let intent = 'list';
  let filterType = null;
  let filterValue = null;

  // Intent: Lọc theo điều kiện
  if (/(vay|khoan vay)/.test(lowerNoAccent)) {
    intent = 'filter';
    filterType = 'product_type';
    filterValue = 'Loan';
  } else if (/(the tin dung|the atm)/.test(lowerNoAccent)) {
    intent = 'filter';
    filterType = 'product_type';
    filterValue = 'Card';
  } else if (/tiet kiem/.test(lowerNoAccent)) {
    intent = 'filter';
    filterType = 'product_type';
    filterValue = 'Savings';
  } else if (/(chi nhanh|branch) ([\p{L}\s]+)/u.test(lowerNoAccent)) {
    intent = 'filter';
    filterType = 'branch_name';
    filterValue = lowerNoAccent.match(/(chi nhanh|branch) ([\p{L}\s]+)/u)[2].trim();
  } else if (/(thang|month) (\d{1,2})/.test(lowerNoAccent)) {
    intent = 'filter';
    filterType = 'month';
    filterValue = parseInt(lowerNoAccent.match(/(thang|month) (\d{1,2})/)[2]);
  } else if (/(tu ngay|from date) (\d{1,2}\/\d{1,2}\/\d{4})/.test(lowerNoAccent)) {
    intent = 'filter';
    filterType = 'date_range';
    const match = lowerNoAccent.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    filterValue = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  }

  const cacheKey = `pending_${intent}_${username}_${filterType || ''}_${filterValue || ''}`;
  const cached = cache.get(cacheKey);
  if (cached && intent !== 'details' && intent !== 'update_status') {
    return cached;
  }

  try {
    // 1️⃣ Liệt kê hoặc lọc hồ sơ
    if (intent === 'list' || intent === 'filter') {
      let query = `
        SELECT pa.application_id, c.full_name, pa.product_type, pa.application_date, b.branch_name, pa.status
        FROM Pending_Applications pa
        JOIN Customers c ON pa.customer_id = c.customer_id
        JOIN Branches b ON pa.branch_id = b.branch_id
        WHERE pa.status = 'Pending'
      `;
      const params = [];

      if (filterType === 'product_type') {
        query += ` AND pa.product_type = @type`;
        params.push({ name: 'type', type: TYPES.NVarChar, value: filterValue });
      } else if (filterType === 'branch_name') {
        query += ` AND LOWER(b.branch_name) LIKE @branch`;
        params.push({ name: 'branch', type: TYPES.NVarChar, value: `%${filterValue.toLowerCase()}%` });
      } else if (filterType === 'month') {
        query += ` AND MONTH(pa.application_date) = @month`;
        params.push({ name: 'month', type: TYPES.Int, value: filterValue });
      } else if (filterType === 'date_range') {
        query += ` AND pa.application_date >= @dateStart`;
        params.push({ name: 'dateStart', type: TYPES.Date, value: filterValue });
      }

      query += ` ORDER BY pa.application_date DESC`;

      const result = await executeQuery(query, params);

      if (!result || result.length === 0) {
        return `📂 Không có hồ sơ tồn đọng ${filterType ? `theo lọc "${filterType}: ${filterValue}"` : ''}.`;
      }

      const list = result.map(r => 
        `🔹 **ID ${r.application_id}** - ${r.full_name} | ${r.product_type}\n📅 Ngày nộp: ${new Date(r.application_date).toLocaleDateString('vi-VN')} | 🏢 ${r.branch_name}`
      ).join('\n\n');

      const response = `📂 **DANH SÁCH HỒ SƠ TỒN ĐỌNG**\n\n${list}\n\n💬 Gõ "Chi tiết hồ sơ <ID>" để xem chi tiết.`;
      cache.set(cacheKey, response);
      return response;
    }

    // 2️⃣ Chi tiết hồ sơ
    if (/(chi tiet ho so|chi tiet ton dong) (\d+)/.test(lowerNoAccent)) {
      const appId = parseInt(lowerNoAccent.match(/(\d+)/)[1]);
      const query = `
        SELECT pa.*, c.full_name, c.phone_number, c.email, b.branch_name
        FROM Pending_Applications pa
        JOIN Customers c ON pa.customer_id = c.customer_id
        JOIN Branches b ON pa.branch_id = b.branch_id
        WHERE pa.application_id = @id
      `;
      const apps = await executeQuery(query, [{ name: 'id', type: TYPES.Int, value: appId }]);
      if (!apps || apps.length === 0) {
        return `❗ Không tìm thấy hồ sơ có ID ${appId}.`;
      }

      const a = apps[0];
      const reply = `📄 **CHI TIẾT HỒ SƠ ID ${a.application_id}**\n\n` +
        `👤 Khách hàng: ${a.full_name}\n` +
        `📞 SĐT: ${a.phone_number || 'Chưa có'}\n` +
        `📧 Email: ${a.email || 'Chưa có'}\n` +
        `📌 Chi nhánh: ${a.branch_name}\n` +
        `📦 Sản phẩm: ${a.product_type}\n` +
        `💰 Số tiền: ${a.amount?.toLocaleString('vi-VN') || 'Không rõ'} VNĐ\n` +
        `📅 Ngày nộp: ${new Date(a.application_date).toLocaleDateString('vi-VN')}\n` +
        `📍 Trạng thái: ${a.status}\n` +
        `📝 Ghi chú: ${a.details || 'Không có'}\n\n` +
        `👉 Để cập nhật trạng thái, nhập: "Cập nhật trạng thái ${a.application_id} hoan tat/reject/pending"`;

      return reply;
    }

    // 3️⃣ Cập nhật trạng thái
    if (/(cap nhat trang thai|update status) (\d+) (hoan tat|reject|pending)/.test(lowerNoAccent)) {
      const match = lowerNoAccent.match(/(\d+) (hoan tat|reject|pending)/);
      const appId = parseInt(match[1]);
      const newStatus = match[2] === 'hoan tat' ? 'Completed' : match[2].charAt(0).toUpperCase() + match[2].slice(1);

      const query = `
        UPDATE Pending_Applications
        SET status = @status, last_updated_date = GETDATE()
        WHERE application_id = @id
      `;
      await executeQuery(query, [
        { name: 'status', type: TYPES.NVarChar, value: newStatus },
        { name: 'id', type: TYPES.Int, value: appId }
      ]);

      return `✅ Đã cập nhật trạng thái hồ sơ ID ${appId} thành "${newStatus}".`;
    }

    return `❓ Vui lòng nhập thêm thông tin, ví dụ:\n` +
      `- Hồ sơ tồn đọng vay\n` +
      `- Hồ sơ tồn đọng chi nhánh Hà Nội\n` +
      `- Chi tiết hồ sơ 101\n` +
      `- Cập nhật trạng thái 101 hoan tat`;
  } catch (err) {
    console.error('❌ Lỗi kịch bản 13:', err.message);
    return `❗ Hệ thống gặp lỗi khi xử lý hồ sơ tồn đọng. Vui lòng thử lại hoặc liên hệ tổng đài TV Bank.`;
  }
  }
  else {
    // Kịch bản fallback
    scenario = 'fallback';
    console.log('Fallback triggered, message:', message);
    finalPromptToGemini = `
${botContext}
Người dùng hỏi: "${message}". 
Trả lời ngắn gọn, thân thiện, đúng trọng tâm về dịch vụ ngân hàng TV Bank. 
Nếu không có thông tin, gợi ý liên hệ tổng đài TV Bank 1800-1234.
    `;
    const cacheKey = `fallback_${username}_${message}`;
    const cachedData = cache.get(cacheKey);
    if (cachedData) {
      console.log('Lấy dữ liệu từ cache:', cacheKey);
      return cachedData;
    }

    try {
      const geminiStart = performance.now();
      const result = await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: finalPromptToGemini }] } ],
        generationConfig: {
          maxOutputTokens: 50,
          temperature: 0.1,
        },
      });
      const response = await result.response;
      const reply = response.text();
      console.log('Thời gian phản hồi Gemini:', performance.now() - geminiStart, 'ms');
      console.log('Phản hồi từ Gemini:', reply);
      console.log('Tổng thời gian xử lý:', performance.now() - startTime, 'ms');
      cache.set(cacheKey, reply);
      return reply;
    } catch (err) {
      console.error('Lỗi gọi Gemini:', err.message);
      const fallbackReply = `Chào bạn! Hệ thống gặp lỗi. Vui lòng thử lại hoặc liên hệ tổng đài TV Bank 1800-1234.`;
      cache.set(cacheKey, fallbackReply);
      return fallbackReply;
    }
  }

// Thử nghiệm
if (require.main === module) {
  const testUsername = 'loan01';
  console.log('--- Test chatbot ---');
  handleUserMessage(testUsername, 'Thông tin cá nhân').then(reply => console.log('Thông tin cá nhân:\n', reply));
  handleUserMessage(testUsername, 'Thời tiết').then(reply => console.log('Ngoài phạm vi:\n', reply));
}
}
module.exports = { handleUserMessage };