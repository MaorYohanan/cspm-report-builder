import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderScreen } from '../governance/_parts/common/testUtils';
import { AccessDenied } from './AccessDenied';
import { Login } from './Login';

describe('Login', () => {
  for (const lang of ['he', 'en'] as const) {
    it(`renders the sign-in card in ${lang}: one h1, an autofocused Google button, a language switch, no app shell`, () => {
      renderScreen(<Login />, { route: '/mock/auth/login', lang });
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      const google = screen.getByRole('button', { name: lang === 'he' ? 'כניסה עם Google' : 'Sign in with Google' });
      expect(google).toHaveFocus();
      expect(screen.getByRole('radio', { name: 'English' })).toBeInTheDocument();
      expect(screen.queryByRole('navigation', { name: /navigation/i })).toBeNull();
      expect(document.documentElement.dir).toBe(lang === 'he' ? 'rtl' : 'ltr');
    });
  }

  it('shows the authentication-failed variant with an alert and a retry', () => {
    renderScreen(<Login />, { route: '/mock/auth/login?state=error', lang: 'en' });
    expect(screen.getByRole('alert')).toHaveTextContent('Sign-in failed');
    expect(screen.getByRole('button', { name: 'Try Google again' })).toBeInTheDocument();
  });

  it('shows a busy state while signing in', () => {
    renderScreen(<Login />, { route: '/mock/auth/login?state=loading', lang: 'en' });
    const button = screen.getByRole('button', { name: 'Signing in…' });
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  it('clicking Google starts signing in', async () => {
    const { user } = renderScreen(<Login />, { route: '/mock/auth/login', lang: 'en' });
    await user.click(screen.getByRole('button', { name: 'Sign in with Google' }));
    expect(screen.getByRole('button', { name: 'Signing in…' })).toBeInTheDocument();
  });

  it('switches language through the toggle', async () => {
    const { user } = renderScreen(<Login />, { route: '/mock/auth/login', lang: 'he' });
    await user.click(screen.getByRole('radio', { name: 'English' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument());
  });
});

describe('AccessDenied', () => {
  for (const lang of ['he', 'en'] as const) {
    it(`explains who you are, what you asked for and what to do next (${lang})`, () => {
      renderScreen(<AccessDenied />, { route: '/mock/auth/access-denied?resource=%2Fmock%2Fadmin%2Fbackup', lang });
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getByText('/mock/admin/backup')).toBeInTheDocument();
      expect(screen.getByText('shira.alon@acme.example')).toBeInTheDocument(); // viewer persona by default
      expect(screen.getByRole('link', { name: lang === 'he' ? 'בקשת גישה' : 'Request access' }).getAttribute('href')).toMatch(/^mailto:access-requests@/);
      expect(screen.getAllByRole('link').length).toBeGreaterThanOrEqual(3); // back + home + request access (navigation is links, not buttons)
    });
  }

  it('uses the role of the URL for the persona', () => {
    renderScreen(<AccessDenied />, { route: '/mock/auth/access-denied?role=editor', lang: 'en' });
    expect(screen.getByText('roni.levi@acme.example')).toBeInTheDocument();
  });

  it('honours loading and error states', () => {
    const { unmount } = renderScreen(<AccessDenied />, { route: '/mock/auth/access-denied?state=loading', lang: 'en' });
    expect(screen.getByTestId('state-loading')).toBeInTheDocument();
    unmount();
    renderScreen(<AccessDenied />, { route: '/mock/auth/access-denied?state=error', lang: 'en' });
    expect(screen.getByTestId('state-error')).toBeInTheDocument();
  });
});
