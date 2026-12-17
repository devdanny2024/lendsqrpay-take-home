import { renderToStaticMarkup } from 'react-dom/server';
import { LoginForm } from '@/components/organisms/login-form';
import { SignupForm } from '@/components/organisms/signup-form';

vi.mock('@/hooks/use-session', () => ({ useSignIn: () => ({ isPending: false }) }));

it.each([LoginForm, SignupForm])('keeps credentials out of the URL before hydration', Form => {
  const html = document.createElement('div');
  html.innerHTML = renderToStaticMarkup(<Form />);
  expect(html.querySelector('form')?.method).toBe('post');
  expect(html.querySelector('button[type="submit"]')).toBeDisabled();
});
