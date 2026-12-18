const fs = require('fs');
const path = require('path');

function buildGatewayUrl(cid) {
  const pinataGateway = process.env.PINATA_GATEWAY_URL || 'https://gateway.pinata.cloud/ipfs';
  return `${pinataGateway.replace(/\/$/, '')}/${cid}`;
}

async function uploadToIpfs(fileBuffer, fileName, mimeType) {
  const pinataJwt = process.env.PINATA_JWT;
  const pinataApiKey = process.env.PINATA_API_KEY;
  const pinataSecret = process.env.PINATA_SECRET;

  if (!pinataJwt && !(pinataApiKey && pinataSecret)) {
    throw new Error('No Pinata credentials configured. Set PINATA_JWT (or PINATA_API_KEY and PINATA_SECRET) in .env');
  }

  const formData = new FormData();
  const fileBlob = new Blob([fileBuffer], { type: mimeType });
  formData.append('file', fileBlob, fileName);

  // Build an ordered list of auth methods to try
  const authMethods = [];
  if (pinataJwt) {
    authMethods.push({
      name: 'JWT',
      headers: { Authorization: `Bearer ${pinataJwt}` },
    });
  }
  if (pinataApiKey && pinataSecret) {
    authMethods.push({
      name: 'API key/secret',
      headers: {
        pinata_api_key: pinataApiKey,
        pinata_secret_api_key: pinataSecret,
      },
    });
  }

  let lastError = null;
  for (const method of authMethods) {
    let response;
    let retries = 3;
    while (retries > 0) {
      try {
        response = await fetch('https://api.pinata.cloud/pinning/pinFileToIPFS', {
          method: 'POST',
          headers: method.headers,
          body: formData,
        });
        break; // Success or non-network error
      } catch (err) {
        lastError = err.message;
        retries--;
        if (retries === 0) break;
        await new Promise(r => setTimeout(r, 1000));
      }
    }

    if (!response) {
      // Network error (e.g. fetch failed) after all retries
      continue;
    }

    if (response.ok) {
      const payload = await response.json();
      const cid = payload.IpfsHash;
      return {
        cid,
        provider: 'pinata',
        gatewayUrl: buildGatewayUrl(cid),
        localPath: null,
      };
    }

    // 401/403 means this auth method didn't work — try the next one
    if (response.status === 401 || response.status === 403) {
      lastError = `Pinata ${method.name} rejected (${response.status})`;
      console.warn(`${lastError}, trying next auth method...`);
      continue;
    }

    // Other HTTP errors (5xx, etc.) are not auth-related — fail immediately
    throw new Error(`Pinata upload failed: ${response.status}`);
  }

  throw new Error(lastError || 'Pinata upload failed: all auth methods exhausted');
}

async function retrieveFromIpfs(metadata) {
  if (metadata.localPath && fs.existsSync(metadata.localPath)) {
    const buffer = fs.readFileSync(metadata.localPath);
    return {
      buffer,
      contentType: metadata.mimeType || 'application/octet-stream',
      fileName: metadata.fileName,
      source: 'local',
    };
  }

  const gatewayUrl = metadata.gatewayUrl || buildGatewayUrl(metadata.cid);
  const response = await fetch(gatewayUrl);

  if (!response.ok) {
    throw new Error(`Unable to retrieve ${metadata.cid}: ${response.status}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  return {
    buffer,
    contentType: response.headers.get('content-type') || metadata.mimeType || 'application/octet-stream',
    fileName: metadata.fileName || metadata.cid,
    source: 'gateway',
  };
}

module.exports = {
  uploadToIpfs,
  retrieveFromIpfs,
};
