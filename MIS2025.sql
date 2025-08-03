--------------------TẠO CƠ SỞ DỮ LIỆU------------------------
-- Tạo cơ sở dữ liệu
CREATE DATABASE QuanlyTVBank;
GO

-- Sử dụng cơ sở dữ liệu
USE QuanlyTVBank;
GO

-- Kịch bản 1: Thông tin sản phẩm vay tiêu dùng
CREATE TABLE Loan_Products (
    product_id INT PRIMARY KEY IDENTITY(1,1),
    product_name VARCHAR(255) NOT NULL UNIQUE,
    description TEXT,
    min_loan_amount DECIMAL(18,2) NOT NULL,
    max_loan_amount DECIMAL(18,2) NOT NULL,
    min_term_months INT NOT NULL,
    max_term_months INT NOT NULL,
    interest_rate_type VARCHAR(50),
    default_interest_rate DECIMAL(5,4),
    eligibility_criteria TEXT,
    required_documents TEXT,
    status VARCHAR(50) DEFAULT 'Active',
    last_updated_date DATETIME DEFAULT GETDATE()
);


-- Kịch bản 2: Thông tin sản phẩm tiết kiệm
CREATE TABLE Savings_Products (
    product_id INT PRIMARY KEY IDENTITY(1,1),
    product_name VARCHAR(255) NOT NULL UNIQUE,
    description TEXT,
    min_deposit_amount DECIMAL(18,2) NOT NULL,
    term_options VARCHAR(255),
    interest_rate DECIMAL(5,4),
    interest_payout_frequency VARCHAR(50),
    withdrawal_policy TEXT,
    status VARCHAR(50) DEFAULT 'Active',
    last_updated_date DATETIME DEFAULT GETDATE()
);


-- Kịch bản 3: Hướng dẫn mở tài khoản/thẻ
CREATE TABLE Account_Opening_Guide (
    guide_id INT PRIMARY KEY IDENTITY(1,1),
    type VARCHAR(50) NOT NULL,
    steps TEXT NOT NULL,
    requirements TEXT,
    online_process_link VARCHAR(255),
    branch_visit_info TEXT,
    last_updated_date DATETIME DEFAULT GETDATE()
);


-- Kịch bản 4: Hướng dẫn chuyển khoản
CREATE TABLE Transfer_Guide (
    guide_id INT PRIMARY KEY IDENTITY(1,1),
    channel VARCHAR(50) NOT NULL,
    transfer_type VARCHAR(50) NOT NULL,
    steps TEXT NOT NULL,
    limitations TEXT,
    faq TEXT,
    last_updated_date DATETIME DEFAULT GETDATE()
);


-- Kịch bản 5: Khóa thẻ khẩn cấp/Báo mất thẻ
CREATE TABLE Emergency_Card_Services (
    service_id INT PRIMARY KEY IDENTITY(1,1),
    service_type VARCHAR(50) NOT NULL,
    steps TEXT NOT NULL,
    hotline_number VARCHAR(20) NOT NULL,
    online_lock_link VARCHAR(255),
    notes TEXT,
    last_updated_date DATETIME DEFAULT GETDATE()
);


-- Kịch bản 6: Thay đổi thông tin cá nhân, mật khẩu
CREATE TABLE Personal_Info_Change_Guide (
    guide_id INT PRIMARY KEY IDENTITY(1,1),
    change_type VARCHAR(100) NOT NULL UNIQUE,
    process_steps TEXT NOT NULL,
    required_documents TEXT,
    online_process_available BIT DEFAULT 0, -- Changed BOOLEAN DEFAULT FALSE to BIT DEFAULT 0
    last_updated_date DATETIME DEFAULT GETDATE()
);


-- Kịch bản 7: Báo cáo tổng quan doanh số chi nhánh/phòng ban
CREATE TABLE Branches (
    branch_id INT PRIMARY KEY IDENTITY(1,1),
    branch_name VARCHAR(255) NOT NULL UNIQUE,
    location VARCHAR(255)
);


CREATE TABLE Departments (
    department_id INT PRIMARY KEY IDENTITY(1,1),
    department_name VARCHAR(255) NOT NULL,
    branch_id INT,
    CONSTRAINT FK_Departments_Branches FOREIGN KEY (branch_id) REFERENCES Branches(branch_id)
);


CREATE TABLE Customers (
    customer_id BIGINT PRIMARY KEY IDENTITY(1,1),
    full_name VARCHAR(255) NOT NULL,
    date_of_birth DATE,
    id_number VARCHAR(50) UNIQUE,
    phone_number VARCHAR(20),
    email VARCHAR(255),
    address TEXT,
    customer_segment VARCHAR(100),
    onboarding_date DATE,
    last_updated_date DATETIME DEFAULT GETDATE()
);


CREATE TABLE Employees (
    employee_id INT PRIMARY KEY IDENTITY(1,1),
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    position VARCHAR(100),
    department_id INT,
    branch_id INT,
    status VARCHAR(50) DEFAULT 'Active',
    email VARCHAR(255) UNIQUE,
    phone_number VARCHAR(20),
    CONSTRAINT FK_Employees_Departments FOREIGN KEY (department_id) REFERENCES Departments(department_id),
    CONSTRAINT FK_Employees_Branches FOREIGN KEY (branch_id) REFERENCES Branches(branch_id)
);


CREATE TABLE Accounts (
    account_id BIGINT PRIMARY KEY IDENTITY(1,1),
    customer_id BIGINT NOT NULL,
    account_number VARCHAR(50) NOT NULL UNIQUE,
    account_type VARCHAR(50) NOT NULL,
    balance DECIMAL(18,2) NOT NULL DEFAULT 0.00,
    currency VARCHAR(10) DEFAULT 'VND',
    open_date DATE NOT NULL,
    status VARCHAR(50) DEFAULT 'Active',
    last_updated_date DATETIME DEFAULT GETDATE(),
    CONSTRAINT FK_Accounts_Customers FOREIGN KEY (customer_id) REFERENCES Customers(customer_id)
);


CREATE TABLE Transactions (
    transaction_id BIGINT PRIMARY KEY IDENTITY(1,1),
    customer_id BIGINT NOT NULL,
    account_id BIGINT NOT NULL,
    transaction_type VARCHAR(50) NOT NULL,
    amount DECIMAL(18,2) NOT NULL,
    transaction_date DATETIME NOT NULL DEFAULT GETDATE(),
    branch_id INT,
    employee_id INT,
    description TEXT,
    CONSTRAINT FK_Transactions_Customers FOREIGN KEY (customer_id) REFERENCES Customers(customer_id),
    CONSTRAINT FK_Transactions_Accounts FOREIGN KEY (account_id) REFERENCES Accounts(account_id),
    CONSTRAINT FK_Transactions_Branches FOREIGN KEY (branch_id) REFERENCES Branches(branch_id),
    CONSTRAINT FK_Transactions_Employees FOREIGN KEY (employee_id) REFERENCES Employees(employee_id)
);


CREATE TABLE Sales_Performance (
    report_date DATE NOT NULL,
    branch_id INT NOT NULL,
    department_id INT NOT NULL,
    total_sales_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00,
    number_of_transactions INT NOT NULL DEFAULT 0,
    last_updated_date DATETIME DEFAULT GETDATE(),
    PRIMARY KEY (report_date, branch_id, department_id),
    CONSTRAINT FK_Sales_Performance_Branches FOREIGN KEY (branch_id) REFERENCES Branches(branch_id),
    CONSTRAINT FK_Sales_Performance_Departments FOREIGN KEY (department_id) REFERENCES Departments(department_id)
);


-- Kịch bản 8: Tình hình phân bổ nguồn lực/nhân sự hiện tại
CREATE TABLE Shifts (
    shift_id INT PRIMARY KEY IDENTITY(1,1),
    shift_name VARCHAR(50) NOT NULL UNIQUE,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL
);


CREATE TABLE Employee_Attendance (
    attendance_id BIGINT PRIMARY KEY IDENTITY(1,1),
    employee_id INT NOT NULL,
    attendance_date DATE NOT NULL,
    shift_id INT,
    check_in_time DATETIME,
    check_out_time DATETIME,
    status VARCHAR(50) NOT NULL,
    notes TEXT,
    CONSTRAINT FK_Employee_Attendance_Employees FOREIGN KEY (employee_id) REFERENCES Employees(employee_id),
    CONSTRAINT FK_Employee_Attendance_Shifts FOREIGN KEY (shift_id) REFERENCES Shifts(shift_id)
);


-- Kịch bản 9: Tình hình giải quyết các hồ sơ tồn đọng
CREATE TABLE Application_Types (
    application_type_id INT PRIMARY KEY IDENTITY(1,1),
    type_name VARCHAR(100) NOT NULL UNIQUE
);


CREATE TABLE Applications (
    application_id BIGINT PRIMARY KEY IDENTITY(1,1),
    customer_id BIGINT NOT NULL,
    application_type_id INT NOT NULL,
    submission_date DATETIME NOT NULL,
    current_status VARCHAR(50) NOT NULL,
    last_status_change_date DATETIME DEFAULT GETDATE(),
    assigned_to_employee_id INT,
    due_date DATETIME,
    is_backlog BIT DEFAULT 0, -- Changed BOOLEAN DEFAULT FALSE to BIT DEFAULT 0
    notes TEXT,
    CONSTRAINT FK_Applications_Customers FOREIGN KEY (customer_id) REFERENCES Customers(customer_id),
    CONSTRAINT FK_Applications_Application_Types FOREIGN KEY (application_type_id) REFERENCES Application_Types(application_type_id),
    CONSTRAINT FK_Applications_Employees FOREIGN KEY (assigned_to_employee_id) REFERENCES Employees(employee_id)
);


-- Kịch bản 10: Đề xuất đào tạo cho nhân viên (dựa trên AI)
CREATE TABLE Skills (
    skill_id INT PRIMARY KEY IDENTITY(1,1),
    skill_name VARCHAR(100) NOT NULL UNIQUE,
    category VARCHAR(100)
);


CREATE TABLE Employee_Skills (
    employee_skill_id BIGINT PRIMARY KEY IDENTITY(1,1),
    employee_id INT NOT NULL,
    skill_id INT NOT NULL,
    proficiency_level INT,
    last_assessment_date DATE,
    CONSTRAINT UQ_Employee_Skill UNIQUE (employee_id, skill_id),
    CONSTRAINT FK_Employee_Skills_Employees FOREIGN KEY (employee_id) REFERENCES Employees(employee_id),
    CONSTRAINT FK_Employee_Skills_Skills FOREIGN KEY (skill_id) REFERENCES Skills(skill_id)
);


CREATE TABLE Training_Programs (
    program_id INT PRIMARY KEY IDENTITY(1,1),
    program_name VARCHAR(255) NOT NULL UNIQUE,
    description TEXT,
    target_roles TEXT,
    required_skills TEXT,
    duration_hours INT,
    platform VARCHAR(100),
    provider VARCHAR(255),
    cost DECIMAL(18,2)
);


CREATE TABLE AI_Training_Recommendations (
    recommendation_id BIGINT PRIMARY KEY IDENTITY(1,1),
    employee_id INT NOT NULL,
    program_id INT NOT NULL,
    recommendation_date DATETIME NOT NULL DEFAULT GETDATE(),
    reason TEXT,
    relevance_score DECIMAL(3,2),
    CONSTRAINT FK_AI_Recommendations_Employees FOREIGN KEY (employee_id) REFERENCES Employees(employee_id),
    CONSTRAINT FK_AI_Recommendations_Training_Programs FOREIGN KEY (program_id) REFERENCES Training_Programs(program_id)
);


-- Kịch bản 11: Tra cứu thông tin khách hàng 360 độ nhanh
-- (Các bảng Customers, Accounts, Transactions đã được tạo ở trên)


CREATE TABLE Customer_Products (
    customer_product_id BIGINT PRIMARY KEY IDENTITY(1,1),
    customer_id BIGINT NOT NULL,
    product_reference_id INT,
    product_type VARCHAR(50) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE,
    status VARCHAR(50) DEFAULT 'Active',
    CONSTRAINT FK_Customer_Products_Customers FOREIGN KEY (customer_id) REFERENCES Customers(customer_id)
);


CREATE TABLE Credit_Scores (
    score_id BIGINT PRIMARY KEY IDENTITY(1,1),
    customer_id BIGINT NOT NULL,
    score INT NOT NULL,
    score_date DATE NOT NULL,
    source VARCHAR(100),
    CONSTRAINT FK_Credit_Scores_Customers FOREIGN KEY (customer_id) REFERENCES Customers(customer_id)
);


CREATE TABLE Customer_Interactions (
    interaction_id BIGINT PRIMARY KEY IDENTITY(1,1),
    customer_id BIGINT NOT NULL,
    interaction_date DATETIME NOT NULL DEFAULT GETDATE(),
    channel VARCHAR(50) NOT NULL,
    type VARCHAR(100),
    summary TEXT,
    employee_id INT,
    CONSTRAINT FK_Customer_Interactions_Customers FOREIGN KEY (customer_id) REFERENCES Customers(customer_id),
    CONSTRAINT FK_Customer_Interactions_Employees FOREIGN KEY (employee_id) REFERENCES Employees(employee_id)
);


CREATE TABLE Fraud_Alerts (
    alert_id BIGINT PRIMARY KEY IDENTITY(1,1),
    customer_id BIGINT NOT NULL,
    transaction_id BIGINT,
    alert_type VARCHAR(100) NOT NULL,
    alert_date DATETIME NOT NULL DEFAULT GETDATE(),
    status VARCHAR(50) DEFAULT 'New',
    notes TEXT,
    investigated_by_employee_id INT,
    CONSTRAINT FK_Fraud_Alerts_Customers FOREIGN KEY (customer_id) REFERENCES Customers(customer_id), -- Corrected typo here
    CONSTRAINT FK_Fraud_Alerts_Transactions FOREIGN KEY (transaction_id) REFERENCES Transactions(transaction_id),
    CONSTRAINT FK_Fraud_Alerts_Employees FOREIGN KEY (investigated_by_employee_id) REFERENCES Employees(employee_id)
);