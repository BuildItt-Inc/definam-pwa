import { loginSchema, registerSchema } from '../auth';

describe('Auth validation schemas (Android keyboard whitespace tolerance)', () => {
  it('accepts trailing whitespace on login username and trims it', () => {
    const parsed = loginSchema.safeParse({
      username: 'chidi_oscar ',
      password: 'password123',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.username).toBe('chidi_oscar');
    }
  });

  it('rejects internal spaces in login username', () => {
    const parsed = loginSchema.safeParse({
      username: 'chidi oscar',
      password: 'password123',
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.message).toBe('Username cannot contain spaces');
    }
  });

  it('accepts trailing whitespace on registration username and trims it', () => {
    const parsed = registerSchema.safeParse({
      username: 'chisom123 ',
      password: 'password1',
      access_code: 'ind-7k2m-q9 ',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.username).toBe('chisom123');
      expect(parsed.data.access_code).toBe('IND-7K2M-Q9');
    }
  });
});
