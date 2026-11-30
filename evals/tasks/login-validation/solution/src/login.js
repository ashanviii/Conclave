const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function handleLogin(body, users) {
  const fields = [];
  const isObj = body !== null && typeof body === 'object';
  const email = isObj && typeof body.email === 'string' ? body.email.trim().toLowerCase() : null;
  const password = isObj && typeof body.password === 'string' ? body.password : null;
  if (!email || !EMAIL.test(email)) fields.push('email');
  if (password === null || password.length < 8) fields.push('password');
  if (fields.length) return { status: 400, body: { error: 'Invalid input', fields } };

  const user = users.find((u) => u.email.toLowerCase() === email);
  if (!user || user.password !== password) {
    return { status: 401, body: { error: 'Invalid credentials' } };
  }
  return { status: 200, body: { ok: true, email: user.email } };
}
