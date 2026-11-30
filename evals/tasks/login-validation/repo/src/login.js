// Handles POST /login bodies. Returns { status, body }.
export function handleLogin(body, users) {
  const user = users.find((u) => u.email === body.email);
  if (!user || user.password !== body.password) {
    return { status: 401, body: { error: 'Invalid credentials' } };
  }
  return { status: 200, body: { ok: true, email: user.email } };
}
