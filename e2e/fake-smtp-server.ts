// A mail server that keeps what it is sent, for the browser tests: `node e2e/fake-smtp-server.ts`. It speaks as much SMTP as nodemailer
// asks of a server that offers nothing, and a test reads the messages over HTTP: /messages?to=<address>, oldest first.
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { PORTS } from './ports.ts';

const messages: { to: string; text: string }[] = [];

/** A message's body as it was written: the headers dropped and quoted-printable undone, which nodemailer uses for long lines. */
function bodyOf(raw: string): string {
  const at = raw.indexOf('\n\n');
  const body = at < 0 ? raw : raw.slice(at + 2);
  return body
    .replace(/=\n/g, '')
    .replace(/=([0-9A-F]{2})/g, (_match, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

const smtp = createTcpServer((socket) => {
  let buffer = '';
  let to = '';
  let data: string[] | undefined;
  const say = (line: string) => socket.write(`${line}\r\n`);
  socket.on('error', () => undefined);
  socket.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    for (let end = buffer.indexOf('\r\n'); end >= 0; end = buffer.indexOf('\r\n')) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (data) {
        if (line === '.') {
          messages.push({ to, text: bodyOf(data.join('\n')) });
          data = undefined;
          say('250 kept');
        } else data.push(line.startsWith('.') ? line.slice(1) : line);
        continue;
      }
      const verb = line.slice(0, 4).toUpperCase();
      if (verb === 'RCPT') to = /<([^>]*)>/.exec(line)?.[1] ?? '';
      if (verb === 'DATA') {
        data = [];
        say('354 go on');
      } else if (verb === 'QUIT') socket.end('221 bye\r\n');
      else say('250 ok');
    }
  });
  say('220 fake mail');
});

const inbox = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const to = url.searchParams.get('to')?.toLowerCase();
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify(messages.filter((each) => !to || each.to.toLowerCase() === to)));
});

smtp.listen(PORTS.smtp, '127.0.0.1');
inbox.listen(PORTS.inbox, '127.0.0.1', () => console.log(`fake mail server on ${PORTS.smtp}`));
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => process.exit(0));
