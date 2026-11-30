const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const { hash } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
if (typeof hash !== 'string' || hash === '') throw new Error('the fingerprint has no hash');
console.log(hash);
