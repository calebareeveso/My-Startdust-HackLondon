const fetch = require('node-fetch');
const API_KEY = process.env.ELEVENLABS_API_KEY;
const AGENT_ID = 'agent_1701khz2fkm6fpatfs601dpfn1w9';
(async () => {
  const res = await fetch(`https://api.elevenlabs.io/v1/convai/agents/${AGENT_ID}`, {
    headers: { 'xi-api-key': API_KEY }
  });
  const data = await res.json();
  console.log(JSON.stringify(data, null, 2));
})();
