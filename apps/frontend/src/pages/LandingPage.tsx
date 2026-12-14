import { Link } from '@tanstack/react-router';

export function LandingPage() {
  return (
    <main className="landing">
      <section className="intro" aria-labelledby="page-title">
        <p className="eyebrow">Без регистрации и лишних шагов</p>
        <h1 id="page-title">Запись на звонок</h1>
        <p className="description">
          Познакомьтесь с доступными типами встреч и выберите подходящий звонок.
        </p>
        <Link className="primary-link" to="/book" aria-describedby="booking-notice">
          Посмотреть типы встреч <span aria-hidden="true">→</span>
        </Link>
        <p className="notice" id="booking-notice">
          Выберите время и подтвердите запись без регистрации
        </p>
      </section>

      <section className="steps-card" aria-labelledby="steps-title">
        <p className="eyebrow">Всё просто</p>
        <h2 id="steps-title">Как это работает</h2>
        <ol className="steps">
          <li>Выберите тип встречи</li>
          <li>Выберите свободное время</li>
          <li>Запишитесь на звонок</li>
        </ol>
      </section>
    </main>
  );
}
