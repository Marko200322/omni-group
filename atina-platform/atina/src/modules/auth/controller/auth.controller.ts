import { Request, Response } from 'express';
import { AuthService, isTwoFactorChallenge } from '../service/auth.service';
import { createWorkflowChainAuthBootstrapAdapter } from '../service/workflow-chain-auth-bootstrap.adapter';
import { sendSuccess, sendCreated } from '../../../utils/response';
import { config } from '../../../config';
import { headerFirst } from '../../../utils/http-headers';
import { clientRequestMeta } from '../../../utils/client-request-meta';

export class AuthController {
  private service: AuthService;

  constructor(service?: AuthService) {
    this.service =
      service ??
      new AuthService({ postLoginBootstrap: createWorkflowChainAuthBootstrapAdapter() });
  }

  register = async (req: Request, res: Response): Promise<void> => {
    const result = await this.service.register(req.body, { client: clientRequestMeta(req) });
    sendCreated(res, result, 'Registration successful');
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const { email, password, rememberMe } = req.body;
    const ip = req.ip || req.socket.remoteAddress || '';
    const userAgent = headerFirst(req.headers['user-agent']) || '';
    const result = await this.service.login(email, password, ip, userAgent, rememberMe ?? false);
    if (isTwoFactorChallenge(result)) {
      sendSuccess(res, result, 'Two-factor authentication required');
      return;
    }
    sendSuccess(res, result, 'Login successful');
  };

  completeTwoFactorLogin = async (req: Request, res: Response): Promise<void> => {
    const { challengeToken, code } = req.body;
    const ip = req.ip || req.socket.remoteAddress || '';
    const userAgent = headerFirst(req.headers['user-agent']) || '';
    const result = await this.service.completeTwoFactorLogin(challengeToken, code, ip, userAgent);
    sendSuccess(res, result, 'Login successful');
  };

  getTwoFactorStatus = async (req: Request, res: Response): Promise<void> => {
    const status = await this.service.getTwoFactorStatus(req.user!.userId);
    sendSuccess(res, status);
  };

  startTwoFactorSetup = async (req: Request, res: Response): Promise<void> => {
    const result = await this.service.startTwoFactorSetup(req.user!.userId);
    sendSuccess(res, result, 'Scan the QR code with your authenticator app');
  };

  confirmTwoFactorSetup = async (req: Request, res: Response): Promise<void> => {
    const { code } = req.body;
    const ip = req.ip || req.socket?.remoteAddress || '';
    const userAgent = headerFirst(req.headers?.['user-agent']) || '';
    const result = await this.service.confirmTwoFactorSetup(req.user!.userId, code, ip, userAgent);
    sendSuccess(res, result, 'Two-factor authentication enabled');
  };

  disableTwoFactor = async (req: Request, res: Response): Promise<void> => {
    const { password, code } = req.body;
    await this.service.disableTwoFactor(req.user!.userId, password, code);
    sendSuccess(res, { enabled: false }, 'Two-factor authentication disabled');
  };

  refreshToken = async (req: Request, res: Response): Promise<void> => {
    const { refreshToken } = req.body;
    const ip = req.ip || req.socket?.remoteAddress || '';
    const userAgent = headerFirst(req.headers?.['user-agent']) || '';
    const tokens = await this.service.refreshTokens(refreshToken, ip, userAgent);
    sendSuccess(res, tokens, 'Tokens refreshed');
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    const { refreshToken } = req.body;
    if (refreshToken) await this.service.logout(refreshToken);
    sendSuccess(res, null, 'Logged out successfully');
  };

  sessionActive = async (req: Request, res: Response): Promise<void> => {
    const { refreshToken } = req.body as { refreshToken: string };
    const active = await this.service.isRefreshSessionActive(refreshToken);
    sendSuccess(res, { active }, active ? 'Session active' : 'Session revoked or expired');
  };

  getMe = async (req: Request, res: Response): Promise<void> => {
    const user = await this.service.getMe(req.user!.userId);
    sendSuccess(res, user);
  };

  forgotPassword = async (req: Request, res: Response): Promise<void> => {
    const { email } = req.body;
    const result = await this.service.forgotPassword(email);
    sendSuccess(res, {
      message: result.message,
      ...(result.resetToken
        ? { _devToken: result.resetToken, _resetToken: result.resetToken }
        : {}),
    });
  };

  oauthLogin = async (req: Request, res: Response): Promise<void> => {
    const expected = (process.env.OAUTH_BRIDGE_SECRET || process.env.JWT_SECRET || '').trim();
    const provided = String(req.headers['x-omni-oauth-bridge'] || '').trim();
    if (!expected || provided !== expected) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'OAuth bridge unauthorized' } });
      return;
    }
    const ip = req.ip || req.socket.remoteAddress || '';
    const result = await this.service.loginWithOAuth({
      provider: req.body.provider,
      providerUserId: req.body.providerUserId,
      email: req.body.email,
      name: req.body.name,
      emailVerified: req.body.emailVerified,
      ip,
    });
    if (isTwoFactorChallenge(result)) {
      sendSuccess(res, result, 'Two-factor authentication required');
      return;
    }
    sendSuccess(res, result, 'OAuth login successful');
  };

  resetPassword = async (req: Request, res: Response): Promise<void> => {
    const { token, password } = req.body;
    await this.service.resetPassword(token, password);
    sendSuccess(res, null, 'Password reset successful');
  };

  changePassword = async (req: Request, res: Response): Promise<void> => {
    const { currentPassword, newPassword } = req.body;
    await this.service.changePassword(req.user!.userId, currentPassword, newPassword);
    sendSuccess(res, null, 'Password changed successfully');
  };

  verifyEmail = async (req: Request, res: Response): Promise<void> => {
    const { token } = req.params;
    // The emailed link is opened in a browser on the API host; send people to the web login, not raw JSON.
    const fromBrowser = String(req.headers?.accept ?? '').includes('text/html');
    const loginUrl = (ok: boolean) => `${config.app.webUrl.replace(/\/$/, '')}/login?verified=${ok ? 1 : 0}`;
    try {
      await this.service.verifyEmail(token);
    } catch (err) {
      if (fromBrowser) return res.redirect(302, loginUrl(false));
      throw err;
    }
    if (fromBrowser) return res.redirect(302, loginUrl(true));
    sendSuccess(res, null, 'Email verified successfully');
  };
}
