#!/usr/bin/env node
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rootDir = path.resolve(__dirname, '..');
const isWindows = process.platform === 'win32';

function getServicePlan(options = {}) {
  return {
    startHardhatNode: options.hardhatPortAvailable ?? true,
    startRedis: options.redisAvailable ?? true,
  };
}

function canListenOnPort(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

async function probeServices() {
  const [hardhatPortAvailable, redisAvailable] = await Promise.all([
    canListenOnPort(8545),
    canListenOnPort(6379),
  ]);

  return getServicePlan({ hardhatPortAvailable, redisAvailable });
}

function run(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: options.cwd || rootDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWindows,
    env: { ...process.env, ...options.env },
  });

  child.stdout.on('data', (data) => {
    process.stdout.write(`[${options.label || command}] ${data}`);
  });

  child.stderr.on('data', (data) => {
    process.stderr.write(`[${options.label || command}] ${data}`);
  });

  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[${options.label || command}] exited with code ${code}`);
    }
  });

  return child;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export { getServicePlan };

async function main() {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('Usage: node scripts/start-dev.js');
    console.log('Starts Redis, a local Hardhat node, the prototype backend, the worker, and the frontend.');
    process.exit(0);
  }

  const redisCommand = isWindows ? 'redis-server.exe' : 'redis-server';
  const services = await probeServices();

  const compile = run('npx', ['hardhat', 'compile'], { label: 'compile' });
  await new Promise((resolve, reject) => {
    compile.on('exit', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Hardhat compile failed with exit code ${code}`));
      }
    });
  });

  const hardhatNode = services.startHardhatNode ? run('npx', ['hardhat', 'node'], { label: 'hardhat-node' }) : null;
  if (hardhatNode) {
    await wait(5000);
  }

  const redis = services.startRedis ? run(redisCommand, [], { label: 'redis' }) : null;
  const backend = run('node', ['server.js'], { cwd: path.join(rootDir, 'prototype'), label: 'backend' });
  const worker = run('node', ['worker.js'], { cwd: path.join(rootDir, 'prototype'), label: 'worker' });
  const frontend = run('npm', ['run', 'dev'], { cwd: path.join(rootDir, 'frontend'), label: 'frontend' });

  const processes = [hardhatNode, redis, backend, worker, frontend].filter(Boolean);

  const shutdown = () => {
    processes.forEach((child) => child.kill('SIGTERM'));
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
