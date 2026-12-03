// Unit tests never reach a service outside this machine, so they never start an agent or call a model.
// A fetch to any host other than the loopback interface fails the test.
const loopback = ['localhost', '127.0.0.1', '[::1]'];
const realFetch = globalThis.fetch;

globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!loopback.includes(url.hostname)) throw new Error(`Unit tests must not call ${url.host}.`);
  return realFetch(input, init);
};
