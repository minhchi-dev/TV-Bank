// Hàm ẩn/hiện các section

function showSection(sectionId) {
    const sections = document.querySelectorAll('.section');
    sections.forEach(section => {
        section.classList.remove('active');
    });
    document.getElementById(sectionId).classList.add('active');

    // Cuộn đến section đã chọn
    document.getElementById(sectionId).scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Hàm bật/tắt hiển thị mật khẩu
function togglePasswordVisibility(id) {
    const passwordField = document.getElementById(id);
    const toggleIcon = passwordField.nextElementSibling.querySelector('i');
    if (passwordField.type === 'password') {
        passwordField.type = 'text';
        toggleIcon.classList.remove('fa-eye');
        toggleIcon.classList.add('fa-eye-slash');
    } else {
        passwordField.type = 'password';
        toggleIcon.classList.remove('fa-eye-slash');
        toggleIcon.classList.add('fa-eye');
    }
}

// Xử lý form Đăng nhập
// Xử lý form Đăng nhập
document.getElementById('loginForm').addEventListener('submit', async function(event) {
    event.preventDefault();
    const username = document.getElementById('username').value;
    const password = document.getElementById('password').value;

    const errorMessageElement = document.getElementById('loginErrorMessage');
    if (errorMessageElement) {
        errorMessageElement.style.display = 'none';
        errorMessageElement.textContent = '';
    }

    try {
        const response = await fetch('http://localhost:3000/api/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ username, password })
        });
        console.log('Mã trạng thái:', response.status);

        const data = await response.json();
        console.log('Dữ liệu phản hồi:', data);

        if (response.ok) {
            localStorage.setItem('loggedInUsername', data.user.username); // Store username instead of fullName
            console.log('Stored username:', localStorage.getItem('loggedInUsername')); // Debug
            window.location.href = 'dashboard.html';
        } else {
            if (errorMessageElement) {
                errorMessageElement.textContent = data.message;
                errorMessageElement.style.display = 'block';
                errorMessageElement.style.color = 'red';
            }
        }
    } catch (error) {
        console.error('Lỗi khi gọi API đăng nhập:', error);
        if (errorMessageElement) {
            errorMessageElement.textContent = 'Không thể kết nối đến máy chủ. Vui lòng thử lại sau.';
            errorMessageElement.style.display = 'block';
            errorMessageElement.style.color = 'red';
        }
    }
});
// Xử lý form Đăng ký
document.getElementById('registerForm').addEventListener('submit', async function(event) {
    event.preventDefault();
    // Thay đổi ID để khớp với index.html đã chỉnh sửa
    const fullName = document.getElementById('regFullName').value;
    const phone = document.getElementById('regPhone').value; // Số điện thoại sẽ làm username
    const email = document.getElementById('email').value;
    const password = document.getElementById('regPassword').value;
    const confirmPassword = document.getElementById('regConfirmPassword').value;

    const registerErrorMessageElement = document.getElementById('registerErrorMessage'); // Lấy phần tử div lỗi
    if (registerErrorMessageElement) { // Đảm bảo phần tử tồn tại trước khi thao tác
        registerErrorMessageElement.style.display = 'none'; // Ẩn thông báo lỗi cũ
        registerErrorMessageElement.textContent = ''; // Xóa nội dung lỗi cũ
    }

    if (password !== confirmPassword) {
        if (registerErrorMessageElement) {
            registerErrorMessageElement.textContent = 'Mật khẩu xác nhận không khớp.';
            registerErrorMessageElement.style.display = 'block';
            registerErrorMessageElement.style.color = 'red';
        }
        return;
    }

    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
    if (!passwordRegex.test(password)) {
        if (registerErrorMessageElement) {
            registerErrorMessageElement.textContent = 'Mật khẩu tối thiểu 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt.';
            registerErrorMessageElement.style.display = 'block';
            registerErrorMessageElement.style.color = 'red';
        }
        return;
    }

    try {
        // Gửi số điện thoại làm username cho backend
        const username = phone;
        const response = await fetch('http://localhost:3000/api/register', { // Thay đổi PORT nếu bạn dùng cổng khác
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ username, password, fullName, email, phone }) // Gửi các trường cần thiết
        });

        const data = await response.json();

        if (response.ok) {
            if (registerErrorMessageElement) {
                registerErrorMessageElement.textContent = data.message;
                registerErrorMessageElement.style.color = 'green'; // Thông báo thành công màu xanh
                registerErrorMessageElement.style.display = 'block';
            }
            // Có thể reset form hoặc chuyển về trang đăng nhập
            document.getElementById('registerForm').reset();
            // showSection('loginSection'); // Chuyển về trang đăng nhập sau khi đăng ký thành công
            // Giữ lại trên trang đăng ký để người dùng đọc thông báo thành công
        } else {
            if (registerErrorMessageElement) {
                registerErrorMessageElement.textContent = data.message;
                registerErrorMessageElement.style.color = 'red'; // Lỗi màu đỏ
                registerErrorMessageElement.style.display = 'block';
            }
        }
    } catch (error) {
        console.error('Lỗi khi gọi API đăng ký:', error);
        if (registerErrorMessageElement) {
            registerErrorMessageElement.textContent = 'Không thể kết nối đến máy chủ. Vui lòng thử lại sau.';
            registerErrorMessageElement.style.display = 'block';
            registerErrorMessageElement.style.color = 'red';
        }
    }
});

// Xử lý form Xác nhận OTP Đăng ký (bước 2: xác nhận OTP và hoàn tất đăng ký)
document.getElementById('verifyRegisterOtpForm').addEventListener('submit', function(event) {
    event.preventDefault();
    const registerOtp = document.getElementById('registerOtp').value;
    // alert('Đang xác nhận mã OTP đăng ký: ' + registerOtp);
    // Gửi OTP này lên backend để xác nhận đăng ký
    // Nếu OTP đúng, backend sẽ hoàn tất việc tạo tài khoản.
    // alert('Đăng ký tài khoản thành công!');
    showSection('loginSection'); // Chuyển về trang đăng nhập
});


// Biến toàn cục để lưu thông tin liên hệ (email/số điện thoại) đã nhập hợp lệ
let contactInfoForPasswordReset = '';

// Xử lý form Quên mật khẩu (bước 1: gửi thông tin và yêu cầu OTP)
document.getElementById('forgotPasswordForm').addEventListener('submit', function(event) {
    event.preventDefault();
    const usernameOrPhoneInput = document.getElementById('usernameOrPhone');
    const input_value = usernameOrPhoneInput.value.trim();

    // Regex cho số điện thoại 10 chữ số (bắt đầu bằng 0 hoặc +84)
    // Ví dụ: 0912345678 hoặc +84912345678
    const phoneRegex = /^(0|\+84)\d{9}$/;
    // Regex cho địa chỉ Gmail
    const gmailRegex = /^[a-zA-Z0-9._%+-]+@gmail\.com$/i;

    let isValidInput = false;

    if (phoneRegex.test(input_value) && input_value.length === 10 || (input_value.startsWith('+84') && input_value.length === 12)) {
        isValidInput = true;
        contactInfoForPasswordReset = input_value;
    } else if (gmailRegex.test(input_value)) {
        isValidInput = true;
        contactInfoForPasswordReset = input_value;
    } else {
        // alert('Vui lòng nhập đúng định dạng Gmail (ví dụ: example@gmail.com) hoặc số điện thoại 10 chữ số (ví dụ: 0912345678).');
        // Consider displaying an inline error message here instead of an alert
        return; // Dừng xử lý nếu không hợp lệ
    }

    // alert('Đang yêu cầu đặt lại mật khẩu và gửi OTP tới:\n' + contactInfoForPasswordReset);
    // Trong thực tế, bạn sẽ gửi contactInfoForPasswordReset tới server để xử lý và gửi OTP.
    // Sau khi OTP được gửi, chuyển sang section xác nhận OTP.

    // Cập nhật nội dung của thẻ p với thông tin đã nhập (in đậm)
    document.getElementById('otpMessagePassword').innerHTML = `Mã OTP đã được gửi đến <strong>${contactInfoForPasswordReset}</strong> của bạn. Vui lòng nhập mã để đặt lại mật khẩu.`;
    showSection('verifyPasswordOtpSection'); // Chuyển sang section nhập OTP
});

// Xử lý form Xác nhận OTP Quên mật khẩu (bước 2: xác nhận OTP và chuyển sang đặt lại mật khẩu)
document.getElementById('verifyPasswordOtpForm').addEventListener('submit', function(event) {
    event.preventDefault();
    const passwordOtp = document.getElementById('passwordOtp').value;
    // alert('Đang xác nhận mã OTP để đặt lại mật khẩu: ' + passwordOtp);
    // Gửi OTP này lên backend để xác thực
    // Nếu OTP đúng, cho phép người dùng đặt lại mật khẩu.
    // alert('Xác nhận OTP thành công! Vui lòng nhập mật khẩu mới.');
    showSection('resetPasswordSection'); // Chuyển sang section nhập mật khẩu mới
});


// Xử lý form Đặt lại mật khẩu mới
document.getElementById('resetPasswordForm').addEventListener('submit', function(event) {
    event.preventDefault();
    const newPassword = document.getElementById('resetNewPassword').value;
    const confirmPassword = document.getElementById('resetConfirmPassword').value;

    if (newPassword !== confirmPassword) {
        // alert('Mật khẩu xác nhận không khớp.');
        // Consider displaying an inline error message here instead of an alert
        return;
    }

    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
    if (!passwordRegex.test(newPassword)) {
        // alert('Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt.');
        // Consider displaying an inline error message here instead of an alert
        return;
    }

    // alert('Mật khẩu của bạn đã được đặt lại thành công!');
    // Ở đây bạn sẽ gửi newPassword đến API backend để cập nhật mật khẩu
    showSection('loginSection'); // Chuyển về trang đăng nhập sau khi đặt lại thành công
});