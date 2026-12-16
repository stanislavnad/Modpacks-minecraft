import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import pickIcon from '../../assets/fluent-emoji-flat--pick.svg';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import { useAuth } from '../../hooks/useAuth';
import styles from './AuthPage.module.css';

function RegisterForm() {
  const navigate = useNavigate();
  const { register, loading, error: authError, clearError } = useAuth();

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreeTerms, setAgreeTerms] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [localError, setLocalError] = useState('');

  useEffect(() => () => clearError(), [clearError]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setLocalError('');
    clearError();

    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim();

    if (trimmedUsername.length < 3) {
      setLocalError("Ім'я користувача має містити щонайменше 3 символи");
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setLocalError('Введіть коректну адресу Email');
      return;
    }
    if (password.length < 6) {
      setLocalError('Пароль має містити щонайменше 6 символів');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Паролі не співпадають');
      return;
    }
    if (!agreeTerms) {
      setLocalError('Потрібно погодитися з умовами сервісу');
      return;
    }

    try {
      await register({
        username: trimmedUsername,
        email: trimmedEmail,
        password,
      });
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
        <h1 className={styles.title}>Реєстрація</h1>
        <p className={styles.subtitle}>
          Створіть акаунт, щоб зберігати свої модпаки в хмарі
        </p>
      </div>

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {activeError && (
          <div className={styles.errorBox} role="alert">
            {activeError}
          </div>
        )}

        <Input
          label="Ім'я користувача"
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="Введіть нікнейм"
        />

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

        <Input
          label="Підтвердження пароля"
          type={showConfirmPassword ? 'text' : 'password'}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          rightIcon={eyeIcon}
          onRightIconClick={() => setShowConfirmPassword((prev) => !prev)}
        />

        <div className={styles.optionsRow}>
          <label className={styles.checkboxLabel}>
            <input
              type="checkbox"
              checked={agreeTerms}
              onChange={(e) => setAgreeTerms(e.target.checked)}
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
            <span>Погоджуюсь з умовами сервісу</span>
          </label>
        </div>

        <Button
          variant="primary"
          size="lg"
          fullWidth
          type="submit"
          disabled={loading}
        >
          {loading ? 'Реєстрація...' : 'Зареєструватися'}
        </Button>
      </form>

      <p className={styles.bottomPrompt}>
        Вже є акаунт?{' '}
        <Link to="/login" className={styles.accentLink}>
          Увійти
        </Link>
      </p>
    </section>
  );
}

export default RegisterForm;
