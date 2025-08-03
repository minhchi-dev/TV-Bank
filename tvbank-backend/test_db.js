const { executeQuery } = require('./db');
require('dotenv').config();
console.log('DB_DATABASE:', process.env.DB_DATABASE);

async function debugListAllUsers() {
  try {
    // Debug: In ra tên database đang kết nối
    const dbResult = await executeQuery("SELECT DB_NAME() AS current_db");
    if (!dbResult || dbResult.length === 0) {
      console.log('⚠️ Không xác định được database đang dùng.');
    } else {
      console.log('🔥 Đang kết nối đến database:', dbResult[0].current_db);
    }

    // Lấy tất cả username từ 2 bảng
    const customers = await executeQuery("SELECT 'Customer' AS type, customer_id AS id, username FROM Customers");
    const employees = await executeQuery("SELECT 'Employee' AS type, employee_id AS id, username FROM Employees");

    const allUsers = [...customers, ...employees];

    if (allUsers.length === 0) {
      console.log('⚠️ Không tìm thấy username nào trong bảng Customers và Employees.');
    } else {
      console.log('Toàn bộ username hiện có trong hệ thống:');
      allUsers.forEach(user => {
        console.log(`[${user.type}] ID: ${user.id} | Username: ${user.username}`);
      });
    }

  } catch (error) {
    console.error('❌ Lỗi khi lấy danh sách username:', error);
  }
}

debugListAllUsers();
