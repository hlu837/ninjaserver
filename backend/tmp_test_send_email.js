const http = require('http');
const data = JSON.stringify({ email: 'test@example.com' });
const options = {
  hostname: 'localhost',
  port: 5000,
  path: '/api/send-verification-email',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(data),
  },
};
const req = http.request(options, (res) => {
  console.log('STATUS', res.statusCode);
  let body = '';
  res.on('data', (chunk) => (body += chunk));
  res.on('end', () => {
    console.log('BODY', body);
  });
});
req.on('error', (err) => console.error('ERROR', err.message));
req.write(data);
req.end();
