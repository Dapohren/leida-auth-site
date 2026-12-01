const SUPABASE_URL = 'https://jqpykcfsflcqrjbargmx.supabase.co';
const SUPABASE_KEY = 'sb_publishable_CbgBVmhJQIw5zUolhsUQZw_HuPvKrK6';

const sections = ['loading', 'recovery', 'success', 'failure'];
const search = new URLSearchParams(location.search);
const hash = new URLSearchParams(location.hash.slice(1));
const flowType = hash.get('type') || search.get('type') || '';
const route = location.pathname.replace(/\/+$/, '') || '/';
let session = null;

const show = id => sections.forEach(section => {
  document.getElementById(section).classList.toggle('hidden', section !== id);
});

const setLoading = (title, message) => {
  document.getElementById('loading-title').textContent = title;
  document.getElementById('loading-message').textContent = message;
  show('loading');
};

const friendlyError = (message = '') => {
  const normalized = message.toLowerCase();
  if (normalized.includes('expired') || normalized.includes('invalid') || normalized.includes('otp')) {
    return 'Ссылка устарела или уже была использована. Запросите новое письмо в приложении Leida.';
  }
  if (normalized.includes('same password')) return 'Новый пароль должен отличаться от предыдущего.';
  if (normalized.includes('weak') || normalized.includes('password')) return 'Пароль не соответствует требованиям безопасности.';
  return message || 'Не удалось проверить ссылку. Попробуйте запросить новое письмо в приложении Leida.';
};

const fail = message => {
  document.getElementById('failure-message').textContent = friendlyError(message);
  show('failure');
};

const api = async (path, { method = 'GET', body, accessToken } = {}) => {
  const response = await fetch(`${SUPABASE_URL}/auth/v1${path}`, {
    method,
    headers: {
      apikey: SUPABASE_KEY,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });

  let payload = null;
  try { payload = await response.json(); } catch { /* Supabase may return an empty body. */ }
  if (!response.ok) {
    const message = payload?.msg || payload?.message || payload?.error_description || payload?.error || `Ошибка ${response.status}`;
    throw new Error(message);
  }
  return payload;
};

const sessionFromPayload = payload => {
  if (!payload) return null;
  if (payload.access_token) return payload;
  if (payload.session?.access_token) return payload.session;
  return null;
};

const sessionFromHash = () => {
  const accessToken = hash.get('access_token');
  if (!accessToken) return null;
  return {
    access_token: accessToken,
    refresh_token: hash.get('refresh_token') || '',
    expires_in: hash.get('expires_in') || '',
    token_type: hash.get('token_type') || 'bearer'
  };
};

const verifySession = async candidate => {
  if (!candidate?.access_token) throw new Error('В ссылке отсутствует сессия подтверждения.');
  await api('/user', { accessToken: candidate.access_token });
  return candidate;
};

const verifyTokenHash = async () => {
  const tokenHash = search.get('token_hash');
  const type = search.get('type');
  if (!tokenHash || !type) return null;
  const payload = await api('/verify', {
    method: 'POST',
    body: { token_hash: tokenHash, type }
  });
  return sessionFromPayload(payload);
};

const clearSecretsFromAddressBar = () => {
  const safePath = route === '/' ? '/' : `${route}/`;
  history.replaceState({}, document.title, safePath);
};

const deepLink = () => {
  const values = new URLSearchParams();
  if (session?.access_token) values.set('access_token', session.access_token);
  if (session?.refresh_token) values.set('refresh_token', session.refresh_token);
  if (session?.expires_in) values.set('expires_in', session.expires_in);
  values.set('token_type', session?.token_type || 'bearer');
  values.set('type', flowType || (route.includes('reset-password') ? 'recovery' : 'signup'));
  return `leida://auth-callback#${values}`;
};

document.querySelectorAll('.open-app').forEach(button => {
  button.addEventListener('click', () => { location.href = deepLink(); });
});

document.querySelectorAll('.eye').forEach(button => {
  button.addEventListener('click', () => {
    const input = document.getElementById(button.dataset.target);
    input.type = input.type === 'password' ? 'text' : 'password';
    button.setAttribute('aria-label', input.type === 'password' ? 'Показать пароль' : 'Скрыть пароль');
  });
});

const password = document.getElementById('password');
const confirmation = document.getElementById('confirmation');
const formError = document.getElementById('form-error');
const saveButton = document.getElementById('save-password');

const validate = () => {
  const mismatch = confirmation.value.length > 0 && password.value !== confirmation.value;
  confirmation.classList.toggle('invalid', mismatch);
  formError.textContent = mismatch
    ? 'Пароли не совпадают'
    : password.value && password.value.length < 8
      ? 'Пароль должен содержать не менее 8 символов'
      : '';
  return password.value.length >= 8 && confirmation.value.length >= 8 && !mismatch;
};

password.addEventListener('input', validate);
confirmation.addEventListener('input', validate);

document.getElementById('recovery').addEventListener('submit', async event => {
  event.preventDefault();
  if (!validate() || !session?.access_token) return;
  saveButton.disabled = true;
  saveButton.textContent = 'Сохраняем…';
  formError.textContent = '';

  try {
    await api('/user', {
      method: 'PUT',
      accessToken: session.access_token,
      body: { password: password.value }
    });
    password.value = '';
    confirmation.value = '';
    document.getElementById('success-title').textContent = 'Пароль изменён';
    document.getElementById('success-message').textContent = 'Новый пароль сохранён. Теперь можно войти в Leida.';
    show('success');
  } catch (error) {
    formError.textContent = friendlyError(error.message);
    saveButton.disabled = false;
    saveButton.textContent = 'Сохранить пароль';
  }
});

const initialize = async () => {
  const suppliedError = hash.get('error_description') || search.get('error_description') || search.get('error');
  if (suppliedError) {
    clearSecretsFromAddressBar();
    fail(suppliedError);
    return;
  }

  try {
    setLoading('Проверяем ссылку…', 'Безопасно связываемся с Supabase.');
    session = await verifyTokenHash();
    if (!session) session = sessionFromHash();
    session = await verifySession(session);
    clearSecretsFromAddressBar();

    const isRecovery = flowType === 'recovery' || route.includes('reset-password');
    if (isRecovery) {
      show('recovery');
      return;
    }

    document.getElementById('success-title').textContent = 'Аккаунт подтверждён';
    document.getElementById('success-message').textContent = 'Электронная почта подтверждена. Теперь можно войти в Leida.';
    show('success');

    if (/Android|iPhone|iPad/i.test(navigator.userAgent)) {
      setTimeout(() => { location.href = deepLink(); }, 650);
    }
  } catch (error) {
    clearSecretsFromAddressBar();
    fail(error.message);
  }
};

initialize();
