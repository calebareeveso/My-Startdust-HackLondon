const API_KEY = process.env.ELEVENLABS_API_KEY;

(async () => {
  const res = await fetch('https://api.elevenlabs.io/v1/convai/tools', {
    headers: { 'xi-api-key': API_KEY }
  });
  console.log(JSON.stringify(await res.json(), null, 2));
})();
