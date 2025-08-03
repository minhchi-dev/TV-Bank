// server.js
const express = require('express');
const cors = require('cors');
const { executeQuery } = require('./db');
require('dotenv').config();
const path = require('path');
const { GoogleGenerativeAI } = require("@google/generative-ai");

const app = express();
const port = process.env.PORT || 3000;
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY, {
  apiEndpoint: "https://generativelanguage.googleapis.com/v1",
});
const { handleUserMessage } = require('./chatbot');

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/charts', express.static(path.join(__dirname, 'public', 'charts')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// API Đăng nhập
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  console.log('--- Thông tin đăng nhập từ Frontend ---');
  console.log('Username (raw):', username);
  console.log('Username (trimmed):', username ? username.trim() : 'undefined');
  console.log('Password:', password);

  if (!username || !password) {
    console.log('Thiếu username hoặc password');
    return res.status(400).json({ message: 'Vui lòng cung cấp tên đăng nhập và mật khẩu.' });
  }

  try {
    let user = null;
    let userType = null;

    // Kiểm tra danh sách bảng
    const tables = await executeQuery("SELECT TABLE_SCHEMA, TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME IN ('Customers', 'Employees')");
    console.log('Danh sách bảng:', tables);

    // Kiểm tra trong bảng Customers
    const customerQuery = `
      SELECT customer_id, full_name, username, password_hash
      FROM Customers
      WHERE username = @username;
    `;
    const customerResult = await executeQuery(customerQuery, [
      { name: 'username', type: require('tedious').TYPES.NVarChar, value: username.trim() }
    ]);
    console.log('Kết quả truy vấn Customers:', customerResult);

    if (customerResult.length > 0) {
      const customer = customerResult[0];
      console.log('Tìm thấy khách hàng:', customer);
      if (password === customer.password_hash) {
        user = {
          id: customer.customer_id,
          fullName: customer.full_name,
          username: customer.username
        };
        userType = 'customer';
      } else {
        console.log('Mật khẩu không khớp cho khách hàng:', customer.username);
      }
    }

    // Kiểm tra trong bảng Employees
    if (!user) {
      const employeeQuery = `
        SELECT employee_id, first_name, last_name, username, password_hash, position, department_id
        FROM Employees
        WHERE username = @username;
      `;
      const employeeResult = await executeQuery(employeeQuery, [
        { name: 'username', type: require('tedious').TYPES.NVarChar, value: username.trim() }
      ]);
      console.log('Kết quả truy vấn Employees:', employeeResult);

      if (employeeResult.length > 0) {
        const employee = employeeResult[0];
        console.log('Tìm thấy nhân viên:', employee);
        if (password === employee.password_hash) {
          user = {
            id: employee.employee_id,
            fullName: `${employee.first_name} ${employee.last_name}`,
            username: employee.username,
            position: employee.position,
            departmentId: employee.department_id
          };
          userType = 'employee';
        } else {
          console.log('Mật khẩu không khớp cho nhân viên:', employee.username);
        }
      }
    }

    if (user) {
      console.log('Đăng nhập thành công:', user);
      return res.status(200).json({
        user: {
          fullName: user.fullName,
          username: user.username,
          ...(userType === 'employee' && { position: user.position, departmentId: user.departmentId })
        },
        message: 'Đăng nhập thành công!'
      });
    } else {
      console.log('Đăng nhập thất bại: Tên đăng nhập hoặc mật khẩu không đúng.');
      return res.status(401).json({ message: 'Tên đăng nhập hoặc mật khẩu không đúng.' });
    }
  } catch (error) {
    console.error('Lỗi trong quá trình đăng nhập:', error);
    return res.status(500).json({ message: 'Lỗi server khi đăng nhập.' });
  }
});

// API Đăng ký
app.post('/api/register', async (req, res) => {
  const { username, password, fullName, email, phone } = req.body;
  console.log('Register request:', { username, password, fullName, email, phone });

  if (!username || !password || !fullName || !email || !phone) {
    return res.status(400).json({ message: 'Vui lòng điền đầy đủ thông tin đăng ký.' });
  }

  try {
    const checkUserQuery = `
      SELECT
        (SELECT COUNT(*) FROM Customers WHERE username = @username) +
        (SELECT COUNT(*) FROM Employees WHERE username = @username) AS count;
    `;
    const userExistsResult = await executeQuery(checkUserQuery, [
      { name: 'username', type: require('tedious').TYPES.NVarChar, value: username }
    ]);

    if (userExistsResult[0].count > 0) {
      return res.status(409).json({ message: 'Tên đăng nhập đã tồn tại. Vui lòng chọn tên khác.' });
    }

    const passwordHash = password; // Lưu mật khẩu dưới dạng văn bản thuần
    console.log('Password hash (plain):', passwordHash);
    const insertUserQuery = `
      INSERT INTO Customers (full_name, username, password_hash, email, phone_number, registration_date, status)
      VALUES (@full_name, @username, @password_hash, @email, @phone, GETDATE(), 'Active');
    `;
    await executeQuery(insertUserQuery, [
      { name: 'full_name', type: require('tedious').TYPES.NVarChar, value: fullName },
      { name: 'username', type: require('tedious').TYPES.NVarChar, value: username },
      { name: 'password_hash', type: require('tedious').TYPES.NVarChar, value: passwordHash },
      { name: 'email', type: require('tedious').TYPES.NVarChar, value: email },
      { name: 'phone', type: require('tedious').TYPES.NVarChar, value: phone }
    ]);

    return res.status(201).json({ message: 'Đăng ký tài khoản thành công! Vui lòng đăng nhập.' });
  } catch (error) {
    console.error('Error during registration:', error);
    return res.status(500).json({ message: 'Lỗi server khi đăng ký.' });
  }
});

// API Chatbot
app.post('/api/chatbot', async (req, res) => {
  const { message, username } = req.body;
  if (!message || !username) {
    return res.status(400).json({ message: 'Vui lòng cung cấp tin nhắn và tên đăng nhập.' });
  }
  try {
    const reply = await handleUserMessage(username, message);
    console.log('Phản hồi từ chatbot:', reply);
    return res.status(200).json({ reply });
  } catch (error) {
    console.error('Lỗi xử lý tin nhắn chatbot:', error);
    return res.status(500).json({ message: 'Lỗi server khi xử lý yêu cầu chatbot.' });
  }
});

app.listen(port, () => {
  console.log(`Backend server đang chạy tại http://localhost:${port}`);
  console.log(`API đăng nhập: http://localhost:${port}/api/login`);
  console.log(`API đăng ký: http://localhost:${port}/api/register`);
  console.log(`API chatbot: http://localhost:${port}/api/chatbot`);
});