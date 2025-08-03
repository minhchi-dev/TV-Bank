// db.js
const { Connection, Request } = require('tedious');
require('dotenv').config(); // Load environment variables from .env
console.log('🧪 Database từ .env:', process.env.DB_DATABASE);

const config = {
  server: process.env.DB_SERVER,
  authentication: {
    type: process.env.DB_AUTHENTICATION_TYPE === 'Windows' ? 'ntlm' : 'default',
    options: {
      userName: process.env.DB_USER,
      password: process.env.DB_PASSWORD
    }
  },
  options: {
    database: process.env.DB_DATABASE || 'QuanlyTVBank',
    encrypt: true,
    trustServerCertificate: true,
    port: parseInt(process.env.DB_PORT || 1433),
    rowCollectionOnDone: true,
    rowCollectionOnRequestCompletion: true,

    // ✅ Thêm timeout để tránh lỗi ETIMEOUT
    connectionTimeout: 15000,   // 15 giây
    requestTimeout: 15000       // 15 giây
  }
};



function connectToDb() {
    return new Promise((resolve, reject) => {
        const connection = new Connection(config);

        connection.on('connect', (err) => {
            if (err) {
                console.error('Error connecting to SQL Server:', err.message);
                reject(err);
            } else {
                console.log('Successfully connected to SQL Server!');
                resolve(connection);
            }
        });

        connection.on('error', (err) => {
            console.error('SQL Server connection error:', err.message);
            reject(err);
        });

        connection.connect();
    });
}

function executeQuery(query, params = []) {
    return new Promise(async (resolve, reject) => {
        let connection;
        try {
            connection = await connectToDb();
            const request = new Request(query, (err, rowCount, rows) => {
                if (err) {
                    console.error('Error executing query:', err.message);
                    reject(err);
                } else {
                    // console.log(`${rowCount} rows returned.`);
                    // Process rows if needed, rows is an array of arrays of columns
                    const result = rows.map(row => {
                        const obj = {};
                        row.forEach(col => {
                            obj[col.metadata.colName] = col.value;
                        });
                        return obj;
                    });
                    resolve(result);
                }
                connection.close(); // Đóng kết nối sau khi hoàn thành
            });

            // Add parameters if any
            params.forEach(p => {
                request.addParameter(p.name, p.type, p.value);
            });

            connection.execSql(request);

        } catch (error) {
            console.error('Database operation failed:', error);
            if (connection) {
                connection.close();
            }
            reject(error);
        }
    });
}

module.exports = {
    connectToDb,
    executeQuery
};