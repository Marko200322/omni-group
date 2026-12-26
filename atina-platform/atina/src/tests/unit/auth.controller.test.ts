import { Request, Response } from 'express';
import { AuthController } from '../../modules/auth/controller/auth.controller';
import { AuthService } from '../../modules/auth/service/auth.service';

jest.mock('../../modules/auth/service/auth.service');

let mockIsDev = false;
jest.mock('../../config', () => ({
  config: {
    app: {
      get isDev() {
        return mockIsDev;
      },
      webUrl: 'https://web.test/',
    },
    database: {
      host: 'localhost',
      port: 5432,
      name: 'test',
      user: 'test',
      password: 'test',
      ssl: false,
      pool: { min: 2, max: 10 },
    },
    autonomy: { enabled: false },
    features: { scraper: false },
    factoryPhase: 'M0',
    prodMode: 'lean',
  },
}));

const MockAuthService = AuthService as jest.MockedClass<typeof AuthService>;

describe('AuthController', () => {
  let controller: AuthController;
  let mockService: jest.Mocked<AuthService>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockIsDev = false;
    controller = new AuthController();
    mockService = MockAuthService.mock.instances[0] as jest.Mocked<AuthService>;
  });

  const res = (): Response => {
    const json = jest.fn().mockReturnThis();
    return {
      status: jest.fn().mockReturnThis(),
      json,
    } as unknown as Response;
  };

  it('register calls service and sendCreated', async () => {
    mockService.register.mockResolvedValue({ user: {} } as any);
    const r = res();
    await controller.register(
      {
        body: { email: 'a@b.com' },
        ip: '203.0.113.5',
        headers: { 'user-agent': 'node', 'x-client-user-agent': 'Mozilla/5.0 (X11)' },
      } as unknown as Request,
      r,
    );
    expect(mockService.register).toHaveBeenCalledWith(
      { email: 'a@b.com' },
      { client: { ip: '203.0.113.5', userAgent: 'Mozilla/5.0 (X11)' } },
    );
    expect(r.status).toHaveBeenCalledWith(201);
    expect(r.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, message: 'Registration successful' })
    );
  });

  it('login forwards req.ip (trust-proxy resolved) and user-agent', async () => {
    mockService.login.mockResolvedValue({} as any);
    const r = res();
    await controller.login(
      {
        body: { email: 'a@b.com', password: 'p', rememberMe: true },
        ip: '203.0.113.7',
        headers: { 'x-forwarded-for': '10.0.0.1', 'user-agent': 'jest' },
        socket: { remoteAddress: '127.0.0.1' },
      } as unknown as Request,
      r
    );
    expect(mockService.login).toHaveBeenCalledWith('a@b.com', 'p', '203.0.113.7', 'jest', true);
    expect(r.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, message: 'Login successful' })
    );
  });

  it('login uses empty ip and user-agent when not provided', async () => {
    mockService.login.mockResolvedValue({} as any);
    const r = res();
    await controller.login(
      {
        body: { email: 'a@b.com', password: 'p' },
        headers: {},
        socket: { remoteAddress: undefined },
      } as unknown as Request,
      r
    );
    expect(mockService.login).toHaveBeenCalledWith('a@b.com', 'p', '', '', false);
  });

  it('login ignores raw x-forwarded-for and falls back to the socket address', async () => {
    mockService.login.mockResolvedValue({} as any);
    const r = res();
    await controller.login(
      {
        body: { email: 'a@b.com', password: 'p' },
        headers: { 'x-forwarded-for': '198.51.100.2, 10.0.0.1' },
        socket: { remoteAddress: '127.0.0.1' },
      } as unknown as Request,
      r
    );
    expect(mockService.login).toHaveBeenCalledWith('a@b.com', 'p', '127.0.0.1', '', false);
  });

  it('login normalizes array user-agent', async () => {
    mockService.login.mockResolvedValue({} as any);
    const r = res();
    await controller.login(
      {
        body: { email: 'a@b.com', password: 'p' },
        ip: '172.16.0.5',
        headers: { 'user-agent': ['jest-agent'] },
        socket: { remoteAddress: '127.0.0.1' },
      } as unknown as Request,
      r
    );
    expect(mockService.login).toHaveBeenCalledWith('a@b.com', 'p', '172.16.0.5', 'jest-agent', false);
  });

  it('refreshToken', async () => {
    mockService.refreshTokens.mockResolvedValue({ access: 'a' } as any);
    const r = res();
    await controller.refreshToken(
      {
        body: { refreshToken: 'rt' },
        ip: '10.1.2.3',
        headers: { 'user-agent': 'jest-agent' },
      } as unknown as Request,
      r,
    );
    expect(mockService.refreshTokens).toHaveBeenCalledWith('rt', '10.1.2.3', 'jest-agent');
    expect(r.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, message: 'Tokens refreshed' })
    );
  });

  it('logout with refreshToken', async () => {
    mockService.logout.mockResolvedValue(undefined);
    const r = res();
    await controller.logout({ body: { refreshToken: 'rt' } } as Request, r);
    expect(mockService.logout).toHaveBeenCalledWith('rt');
    expect(r.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, message: 'Logged out successfully' })
    );
  });

  it('logout without refreshToken skips service', async () => {
    const r = res();
    await controller.logout({ body: {} } as Request, r);
    expect(mockService.logout).not.toHaveBeenCalled();
    expect(r.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, message: 'Logged out successfully', data: null })
    );
  });

  it('getMe', async () => {
    mockService.getMe.mockResolvedValue({ id: '1' } as any);
    const r = res();
    await controller.getMe({ user: { userId: 'u1' } } as Request, r);
    expect(mockService.getMe).toHaveBeenCalledWith('u1');
  });

  it('forgotPassword omits _devToken when the service withholds the token', async () => {
    mockIsDev = false;
    mockService.forgotPassword.mockResolvedValue({ message: 'If this email exists, a reset link was sent' });
    const r = res();
    await controller.forgotPassword({ body: { email: 'a@b.com' } } as Request, r);
    const payload = (r.json as jest.Mock).mock.calls[0][0];
    expect(payload.data).toEqual({
      message: 'If this email exists, a reset link was sent',
    });
    expect(payload.data._devToken).toBeUndefined();
  });

  it('forgotPassword includes _devToken when the service exposes the token', async () => {
    mockIsDev = true;
    mockService.forgotPassword.mockResolvedValue({
      message: 'If this email exists, a reset link was sent',
      resetToken: 'dev-reset-token',
    });
    const r = res();
    await controller.forgotPassword({ body: { email: 'a@b.com' } } as Request, r);
    const payload = (r.json as jest.Mock).mock.calls[0][0];
    expect(payload.data).toEqual({
      message: 'If this email exists, a reset link was sent',
      _devToken: 'dev-reset-token',
      _resetToken: 'dev-reset-token',
    });
  });

  it('resetPassword', async () => {
    mockService.resetPassword.mockResolvedValue(undefined);
    const r = res();
    await controller.resetPassword({ body: { token: 't', password: 'P@ss1' } } as Request, r);
    expect(mockService.resetPassword).toHaveBeenCalledWith('t', 'P@ss1');
    expect(r.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, message: 'Password reset successful', data: null })
    );
  });

  it('changePassword', async () => {
    mockService.changePassword.mockResolvedValue(undefined);
    const r = res();
    await controller.changePassword(
      { user: { userId: 'u' }, body: { currentPassword: 'a', newPassword: 'b' } } as Request,
      r
    );
    expect(mockService.changePassword).toHaveBeenCalledWith('u', 'a', 'b');
    expect(r.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, message: 'Password changed successfully' })
    );
  });

  it('verifyEmail', async () => {
    mockService.verifyEmail.mockResolvedValue(undefined);
    const r = res();
    await controller.verifyEmail({ params: { token: 'vt' } } as unknown as Request, r);
    expect(mockService.verifyEmail).toHaveBeenCalledWith('vt');
    expect(r.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, message: 'Email verified successfully' })
    );
  });

  it('verifyEmail redirects browsers to the web login with the result', async () => {
    const redirect = jest.fn();
    const html = { params: { token: 'vt' }, headers: { accept: 'text/html,application/xhtml+xml' } };
    mockService.verifyEmail.mockResolvedValueOnce(undefined);
    await controller.verifyEmail(html as unknown as Request, { redirect } as unknown as Response);
    expect(redirect).toHaveBeenLastCalledWith(302, expect.stringMatching(/\/login\?verified=1$/));

    mockService.verifyEmail.mockRejectedValueOnce(new Error('Invalid verification token'));
    await controller.verifyEmail(html as unknown as Request, { redirect } as unknown as Response);
    expect(redirect).toHaveBeenLastCalledWith(302, expect.stringMatching(/\/login\?verified=0$/));
  });

  it('verifyEmail still throws for API clients on a bad token', async () => {
    mockService.verifyEmail.mockRejectedValueOnce(new Error('Invalid verification token'));
    await expect(
      controller.verifyEmail({ params: { token: 'bad' }, headers: {} } as unknown as Request, res()),
    ).rejects.toThrow('Invalid verification token');
  });
});
