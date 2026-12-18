const nodemailer = require('nodemailer');
const db = require('./db');
const path = require('path');

let transporter = null;
let smtpWarningShown = false;

function getTransporter() {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST;
  if (host) {
    transporter = nodemailer.createTransport({
      host,
      port: parseInt(process.env.SMTP_PORT || '587'),
      secure: process.env.SMTP_SECURE === 'true',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  } else {
    if (!smtpWarningShown) {
      smtpWarningShown = true;
      console.log('📧 Email: SMTP not configured. Set SMTP_HOST in .env or install Mailpit on :1025 for email delivery.');
    }
    /* No-op transport for dev — logs instead of sending */
    transporter = {
      sendMail: async (opts) => {
        console.log(`📧 Would send email to ${opts.to}: ${opts.subject}`);
        return { messageId: 'dev-noop' };
      },
    };
  }
  return transporter;
}

async function sendCidEmail(fileRecord) {
  if (!fileRecord.email) {
    console.log(`📧 Skipping email for file ${fileRecord.cid}: user has no email`);
    return false;
  }

  const gatewayUrl = fileRecord.contract_address
    ? `${process.env.PINATA_GATEWAY_URL || 'https://gateway.pinata.cloud/ipfs'}/${fileRecord.cid}`
    : null;

  try {
    const transport = getTransporter();
    const info = await transport.sendMail({
      from: process.env.SMTP_FROM || '"Decentralized Cloud" <noreply@decentralized-cloud.local>',
      to: fileRecord.email,
      subject: `📁 Your file "${fileRecord.file_name || 'untitled'}" is anchored on-chain`,
      html: `
        <!DOCTYPE html>
        <html>
        <head><meta charset="utf-8"></head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #0a0a0a; color: #e4e4e7; padding: 24px;">
          <div style="max-width: 480px; margin: 0 auto; border: 1px solid #27272a; border-radius: 16px; padding: 32px; background: #18181b;">
            <h2 style="margin: 0 0 8px; color: #fff;">✅ On-chain anchored</h2>
            <p style="color: #a1a1aa; margin: 0 0 24px;">Your file has been uploaded to IPFS and anchored to the blockchain.</p>

            <table style="width: 100%; border-collapse: collapse;">
              <tr>
                <td style="padding: 8px 0; color: #71717a; font-size: 13px;">File</td>
                <td style="padding: 8px 0; text-align: right; font-size: 13px; color: #e4e4e7;">${escapeHtml(fileRecord.file_name || 'untitled')}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #71717a; font-size: 13px; border-top: 1px solid #27272a;">Size</td>
                <td style="padding: 8px 0; text-align: right; font-size: 13px; color: #e4e4e7; border-top: 1px solid #27272a;">${fileRecord.file_size ? formatSize(fileRecord.file_size) : '—'}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; color: #71717a; font-size: 13px; border-top: 1px solid #27272a;">CID</td>
                <td style="padding: 8px 0; text-align: right; font-size: 13px; font-family: monospace; color: #22d3ee; border-top: 1px solid #27272a;">${fileRecord.cid}</td>
              </tr>
              ${fileRecord.contract_address ? `
              <tr>
                <td style="padding: 8px 0; color: #71717a; font-size: 13px; border-top: 1px solid #27272a;">Contract</td>
                <td style="padding: 8px 0; text-align: right; font-size: 12px; font-family: monospace; color: #34d399; border-top: 1px solid #27272a;">${fileRecord.contract_address}</td>
              </tr>` : ''}
            </table>

            <div style="margin-top: 24px; padding-top: 24px; border-top: 1px solid #27272a;">
              <a href="${escapeHtml(gatewayUrl)}" style="display: inline-block; padding: 10px 24px; background: linear-gradient(135deg, #06b6d4, #10b981); color: #09090b; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 14px;">
                ⬇  Download from IPFS
              </a>
            </div>

            <p style="color: #52525b; font-size: 12px; margin-top: 24px;">
              This file was encrypted before upload. You need your encryption key to decrypt it after download.
            </p>
          </div>
        </body>
        </html>
      `,
    });

    db.markFileEmailed(fileRecord.id);
    console.log(`📧 CID email sent to ${fileRecord.email} (id=${info.messageId})`);
    return true;
  } catch (err) {
    console.error(`📧 Failed to send email for ${fileRecord.cid}:`, err.message);
    return false;
  }
}

async function sendPendingEmails() {
  const pending = db.getFilesAwaitingEmail();
  for (const file of pending) {
    await sendCidEmail(file);
  }
  return pending.length;
}

function escapeHtml(s) {
  if (!s) return '';
  return String(s).replace(/[&<>"']/g, function (m) {
    if (m === '&') return '&amp;';
    if (m === '<') return '&lt;';
    if (m === '>') return '&gt;';
    if (m === '"') return '&quot;';
    return '&#39;';
  });
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}

module.exports = { sendCidEmail, sendPendingEmails };
