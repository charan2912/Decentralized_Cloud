const { spawn } = require('child_process');
const fs = require('fs');

const server = spawn('node', ['server.js'], {
  env: { ...process.env, JWT_SECRET: 'supersecret', BENCH_MODE: 'calibrated', BENCH_MU: '10.0' },
  stdio: 'inherit'
});

setTimeout(() => {
  const client = spawn('node', ['benchmark_client.js'], {
    env: { ...process.env, JWT_SECRET: 'supersecret' },
    stdio: 'inherit'
  });
  
  client.on('close', (code) => {
    console.log(`Client exited with code ${code}`);
    server.kill();
  });
}, 2000);
