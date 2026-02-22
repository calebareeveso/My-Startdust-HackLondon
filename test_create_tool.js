const API_KEY = process.env.ELEVENLABS_API_KEY;
const payload = {
  name: "generate_visual",
  description: "Generate a visual illustration or diagram for the user based on their request.",
  type: "client",
  parameters: {
    type: "object",
    required: ["prompt", "text"],
    properties: {
      prompt: {
        type: "string",
        description: "A highly detailed image prompt for the generation API describing exactly what to draw."
      },
      text: {
        type: "string",
        description: "The spoken explanation that you will say aloud to the user while the image generates."
      }
    }
  },
  expects_response: true,
  response_timeout_secs: 30
};

(async () => {
  const res = await fetch('https://api.elevenlabs.io/v1/convai/tools', {
    method: 'POST',
    headers: { 'xi-api-key': API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  console.log(res.status, await res.text());
})();
