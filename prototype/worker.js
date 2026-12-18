const Queue = require('bull');
const { loadEnvFile } = require('./envLoader');
const { createContractClient, submitCidToContract } = require('./contractClient');
const db = require('./db');
const emailService = require('./emailService');

loadEnvFile();

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
const jobQueue = new Queue('job-queue', redisUrl);

let contractClient;

async function ensureContractClient() {
  if (!contractClient) {
    contractClient = await createContractClient();
  }

  return contractClient;
}

jobQueue.process(async (job) => {
  console.log('Processing job:', job.data);

  await new Promise((resolve) => setTimeout(resolve, 1500));

  const cid = job.data?.cid;
  const userId = job.data?.userId;

  if (cid) {
    const client = await ensureContractClient();
    const result = await submitCidToContract(client, cid);
    console.log('CID submitted to contract:', cid, result.hash);

    /* Update the database with the tx hash and contract address */
    const fileRecord = db.getFileByCid(cid);
    if (fileRecord) {
      db.updateFile(fileRecord.id, {
        tx_hash: result.hash,
        contract_address: client.contractAddress,
      });

      console.log(`File record updated for CID ${cid} (tx: ${result.hash})`);

      /* Send email notification if user has email */
      const user = db.getUserById(fileRecord.user_id);
      if (user && user.email) {
        const updated = db.getFileByCid(cid);
        emailService.sendCidEmail(updated).catch(err => {
          console.error('Failed to send email:', err.message);
        });
      }
    }

    return {
      ok: true,
      processedAt: new Date().toISOString(),
      txHash: result.hash,
      contractAddress: client.contractAddress,
    };
  }

  console.log('Job processed:', job.id);
  return { ok: true, processedAt: new Date().toISOString() };
});

jobQueue.on('completed', (job) => {
  console.log(`Job ${job.id} completed`);
});

jobQueue.on('failed', (job, err) => {
  console.error(`Job ${job.id} failed`, err);
});
