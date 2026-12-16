import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import pickIcon from '../../assets/fluent-emoji-flat--pick.svg';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import { useAuth } from '../../hooks/useAuth';
import styles from './AuthPage.module.css';

function LoginForm() {
  const navigate = useNavigate();
  const { login, loading, error: authError, clearError } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState('');
  const [forgotHint, setForgotHint] = useState(false);

  useEffect(() => () => clearError(), [clearError]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setLocalError('');
    setForgotHint(false);
    clearError();

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setLocalError('Введіть коректну адресу Email');
      return;
    }
    if (password.length < 6) {
      setLocalError('Пароль має містити щонайменше 6 символів');
      return;
    }

    try {
      await login({ email: trimmedEmail, password, rememberMe });
      navigate('/modpacks');
    } catch {
      // Помилка вже збережена в authError
    }
  };

  const eyeIcon = (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );

  const activeError = localError || authError;

  return (
    <section className={styles.card}>
      <div className={styles.topHeader}>
        <div className={styles.logoBadge} aria-hidden="true">
          <img src={pickIcon} alt="" width="24" height="24" />
        </div>
        <h1 className={styles.title}>Вхід в акаунт</h1>
        <p className={styles.subtitle}>
          Керуйте своїми збірками з будь-якого пристрою
        </p>
      </div>

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {activeError && (
          <div className={styles.errorBox} role="alert">
            {activeError}
          </div>
        )}

        {forgotHint && (
          <div className={styles.infoBox}>
            Якщо ви забули пароль, зверніться до адміністратора або створіть
            новий акаунт.
          </div>
        )}

        <Input
          label="Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="alex@example.com"
        />

        <Input
          label="Пароль"
          type={showPassword ? 'text' : 'password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          rightIcon={eyeIcon}
          onRightIconClick={() => setShowPassword((prev) => !prev)}
        />

        <div className={styles.optionsRow}>
          <label className={styles.checkboxLabel}>
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className={styles.checkboxInput}
            />
            <span className={styles.customCheckbox}>
              <svg
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#ffffff"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
            <span>Запам&apos;ятати мене</span>
          </label>
          <button
            type="button"
            className={`${styles.accentLink} ${styles.linkBtn}`}
            onClick={() => setForgotHint((prev) => !prev)}
          >
            Забули пароль?
          </button>
        </div>

        <Button
          variant="primary"
          size="lg"
          fullWidth
          type="submit"
          disabled={loading}
        >
          {loading ? 'Вхід...' : 'Увійти'}
        </Button>
      </form>

      <p className={styles.bottomPrompt}>
        Немає акаунту?{' '}
        <Link to="/register" className={styles.accentLink}>
          Зареєструватися
        </Link>
      </p>
    </section>
  );
}

export default LoginForm;
