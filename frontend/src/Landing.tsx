import React, { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  ArrowUpRight,
  ArrowRight,
  ChevronRight,
  ShieldCheck,
  Search,
  FileText,
  CheckCircle2,
  BookOpen,
  ClipboardCheck,
  Users,
  Paperclip,
  Globe,
} from "lucide-react";
import Logo from "./Logo";
import LegalNotice from "./LegalNotice";
export default function Landing({
  enter,
}: {
  enter?: (destination?: string) => void;
}) {
  const [transitioning, setTransitioning] = useState(false);
  const [activeRole, setActiveRole] = useState("");
  useEffect(() => {
    // A saved role fragment must not bypass the opening choice on a fresh visit.
    if (["#patient", "#doctor"].includes(window.location.hash)) {
      history.replaceState(null, "", "#choose");
      window.scrollTo(0, 0);
    }
    const restore = () => {
      const role = history.state?.selectedRole || "";
      if (!role && ["#patient", "#doctor"].includes(location.hash)) {
        history.replaceState(null, "", "#choose");
        window.scrollTo(0, 0);
      }
      setActiveRole(role);
    };
    window.addEventListener("popstate", restore);
    window.addEventListener("hashchange", restore);
    return () => {
      window.removeEventListener("popstate", restore);
      window.removeEventListener("hashchange", restore);
    };
  }, []);
  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("scene-live");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.3 },
    );
    document
      .querySelectorAll(".cinema-patient, .cinema-doctor, .cinema-story")
      .forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const activeTransition = useRef<ViewTransition | null>(null);
  const navigating = useRef(false);
  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
      activeTransition.current?.skipTransition();
    },
    [],
  );
  const journey = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)
      return;
    e.preventDefault();
    if (navigating.current) return;
    const target = e.currentTarget.hash;
    const section = document.querySelector<HTMLElement>(target);
    if (!section) return;
    const image = section.querySelector<HTMLImageElement>("img");
    if (image) image.loading = "eager";
    navigating.current = true;
    if (image) await image.decode().catch(() => {});
    const role = ["#patient", "#doctor"].includes(target)
      ? target.slice(1)
      : "";
    const navigate = () => {
      history.pushState({ selectedRole: role }, "", target);
      flushSync(() => setActiveRole(role));
      section.scrollIntoView({ behavior: "instant", block: "start" });
      section.focus({ preventScroll: true });
    };
    if (window.location.hash === target) {
      navigate();
      navigating.current = false;
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      navigate();
      navigating.current = false;
      return;
    }
    // Native snapshots blend the actual outgoing and incoming scenes without a black frame.
    if (typeof document.startViewTransition === "function") {
      section.classList.add("scene-settled");
      const transition = document.startViewTransition(navigate);
      activeTransition.current = transition;
      void transition.ready.catch(() => {});
      void transition.finished
        .catch(() => {})
        .finally(() => {
          navigating.current = false;
          activeTransition.current = null;
        });
      return;
    }
    // Older browsers use a short translucent defocus, keeping content visible.
    setTransitioning(true);
    timers.current = [
      setTimeout(() => {
        navigate();
        timers.current.push(
          setTimeout(() => {
            setTransitioning(false);
            navigating.current = false;
          }, 100),
        );
      }, 180),
    ];
  };
  const open = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (
      enter &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.shiftKey &&
      !e.altKey &&
      e.button === 0
    ) {
      e.preventDefault();
      enter(e.currentTarget.pathname + e.currentTarget.hash);
    }
  };
  const wordmark = (className = "slide-wordmark") => (
    <a
      className={className}
      href="#choose"
      onClick={journey}
      aria-label="Приём — на первый экран"
    >
      приём<span aria-hidden="true">.</span>
    </a>
  );
  return (
    <div
      className={`landing cinematic-site${transitioning ? " is-transitioning" : ""}`}
      data-active-role={activeRole}
    >
      <a className="cinema-skip" href="#workspace" onClick={journey}>
        Перейти к возможностям
      </a>
      <div className="cinema-curtain" aria-hidden="true" />
      <noscript>
        <style>{`.cinematic-site #patient:target,.cinematic-site #doctor:target{display:block}`}</style>
      </noscript>
      <header className="landing-nav">
        {wordmark("header-wordmark")}
        <nav aria-label="Разделы сайта">
          <a href="#how" onClick={journey}>
            Как работает
          </a>
          <a href="#features" onClick={journey}>
            Возможности
          </a>
          <a href="#story" onClick={journey}>
            О проекте
          </a>
        </nav>
        <a className="button" href="/app" onClick={open}>
          Рабочее место
          <ArrowUpRight size={17} />
        </a>
      </header>
      <main>
        <section
          className="cinema-choice"
          id="choose"
          aria-labelledby="choice-title"
        >
          <img
            className="choice-photo"
            src="/visuals/role-choice-photo.webp"
            alt="Две открытые ладони — выбор стороны приёма"
            fetchPriority="high"
          />
          <div className="choice-shade" aria-hidden="true" />
          <div className="choice-heading">
            <h1 id="choice-title">
              Время <em>для главного.</em>
            </h1>
          </div>
          <div className="choice-links" aria-label="Выберите вашу роль">
            <a
              className="role-card patient-card"
              href="#patient"
              onClick={journey}
            >
              Пациент
            </a>
            <a
              className="role-card doctor-card"
              href="#doctor"
              onClick={journey}
            >
              Врач
            </a>
          </div>
          <div className="choice-foot">
            <span>Внимание человеку. Порядок в деталях.</span>
            <a href="#workspace" onClick={journey}>
              Сразу к возможностям <ArrowRight size={16} />
            </a>
          </div>
        </section>
        <section
          className="cinema-patient"
          id="patient"
          tabIndex={-1}
          aria-labelledby="patient-title"
        >
          {wordmark()}
          <img
            src="/visuals/patient-winter-queue.webp"
            alt="Длинная очередь людей на заснеженной дороге под зимним небом"
            loading="lazy"
          />
          <div className="patient-shade" aria-hidden="true" />
          <span className="scene-index">ВНИМАНИЕ К ЧЕЛОВЕКУ</span>
          <div className="patient-copy">
            <h2 id="patient-title">
              Надоело
              <br />
              <em>ждать?</em>
            </h2>
            <a className="cinema-button" href="/app" onClick={open}>
              Открыть Приём <ArrowUpRight size={23} />
            </a>
            <p className="scene-demo">Пространство для врача и пациента</p>
          </div>
          <a className="scene-next" href="#clouds" onClick={journey}>
            Познакомиться с проектом <span>↓</span>
          </a>
        </section>
        <section
          className="cinema-doctor"
          id="doctor"
          tabIndex={-1}
          aria-labelledby="doctor-title"
        >
          {wordmark()}
          <img
            src="/visuals/doctor-documents.webp"
            alt="Гора медицинских бланков, папок и снимков в пустынном пейзаже"
            loading="eager"
            width={1520}
            height={1035}
          />
          <div className="doctor-shade" aria-hidden="true" />
          <span className="scene-index">ВРЕМЯ ВРАЧА</span>
          <div className="doctor-copy">
            <h2 id="doctor-title">
              Надоело
              <br />
              <em>заполнять?</em>
            </h2>
            <a className="cinema-button" href="/app" onClick={open}>
              Открыть Приём <ArrowUpRight size={23} />
            </a>
            <p className="scene-demo">Пространство для врача и пациента</p>
          </div>
          <a className="scene-next" href="#clouds" onClick={journey}>
            Познакомиться с проектом <span>↓</span>
          </a>
        </section>
        <section
          className="cinema-clouds"
          id="clouds"
          tabIndex={-1}
          aria-label="Приём — время для главного"
        >
          <div className="clouds-frame">
            <div className="clouds-desktop">
              <img
                src="/visuals/clouds-editorial-v1.webp"
                alt="Меньше рутины. Приём. Время для главного — крупные буквы за зелёным холмом на фоне облаков."
                loading="lazy"
                width={1672}
                height={941}
              />
              <a
                className="clouds-home"
                href="#choose"
                onClick={journey}
                aria-label="Приём — на первый экран"
              >
                <span className="sr-only">приём.</span>
              </a>
            </div>
            <div className="clouds-mobile">
              <img
                className="clouds-mobile-background"
                src="/visuals/clouds-hills.webp"
                alt="Белые облака над зелёными холмами"
                loading="lazy"
              />
              {wordmark("clouds-mobile-home")}
              <span className="clouds-mobile-caption">МЕНЬШЕ РУТИНЫ</span>
              <h2 className="clouds-mobile-title">ПРИЁМ</h2>
              <img
                className="clouds-mobile-grass"
                src="/visuals/clouds-hills.webp"
                alt=""
                aria-hidden="true"
                loading="lazy"
              />
              <p className="clouds-mobile-slogan">
                Время
                <br />
                для главного.
              </p>
            </div>
          </div>
          <div className="clouds-navigation">
            <div className="clouds-introduction">
              <span>ЗНАКОМСТВО С ПРОЕКТОМ</span>
              <h2>Рабочее пространство врача.</h2>
              <p>
                Записи приёма, карточка пациента и документы — вместе. Меньше
                поиска и повторного заполнения, больше внимания человеку.
              </p>
            </div>
            <a href="#story" onClick={journey}>
              Далее <ArrowRight size={18} />
            </a>
          </div>
        </section>
        <section
          className="cinema-story"
          id="story"
          tabIndex={-1}
          aria-labelledby="story-title"
        >
          {wordmark()}
          <img
            src="/visuals/project-landscape.webp"
            alt="Облака над горными хребтами и тихой зелёной долиной"
            loading="lazy"
          />
          <div className="story-shade" aria-hidden="true" />
          <span className="scene-index">ПРОСТРАНСТВО ДЛЯ ГЛАВНОГО</span>
          <div className="story-copy">
            <h2 id="story-title">
              Больше времени
              <br />
              <em>для человека.</em>
            </h2>
            <p>
              «Приём» помогает врачу собрать сведения,
              <br className="desktop-break" /> проверить главное и подготовить
              документы.
              <br className="desktop-break" /> Чтобы больше внимания оставалось
              пациенту.
            </p>
          </div>
          <div className="story-foot">
            <span>Меньше ожидания. Больше ясности.</span>
            <a href="#how" onClick={journey}>
              Как устроен приём <ArrowRight size={18} />
            </a>
          </div>
        </section>
        <section
          className="product-slide encounter-slide"
          id="workspace"
          tabIndex={-1}
          aria-labelledby="workspace-title"
        >
          {wordmark()}
          <img
            className="pasture-background"
            src="/visuals/pasture-priem-v1.webp"
            alt="Спокойный луг с пасущимися коровами и маленьким указателем Приём"
            loading="lazy"
          />
          <div className="pasture-shade" aria-hidden="true" />
          <div className="product-copy">
            <span className="product-kicker">ПАЦИЕНТЫ И ПРИЁМЫ</span>
            <h2 id="workspace-title">
              Один приём.
              <br />
              <em>Всё рядом.</em>
            </h2>
            <p>
              Пациент, разговор, материалы и история — в одном рабочем
              пространстве. Можно вернуться к прошлому приёму и продолжить
              работу.
            </p>
            <a className="product-link" href="/app#patients" onClick={open}>
              Открыть картотеку <ArrowUpRight size={20} />
            </a>
            <p className="product-note">
              Карточка пациента, материалы и документы связаны между собой.
            </p>
          </div>
          <div
            className="encounter-preview"
            aria-label="Пример организации приёма"
          >
            <span className="product-kicker">РАБОЧЕЕ МЕСТО ВРАЧА</span>
            <h3>
              От знакомства
              <br />
              до документа.
            </h3>
            <dl>
              <div>
                <dt>Пациент</dt>
                <dd>Карточка и история обращений</dd>
              </div>
              <div>
                <dt>Разговор</dt>
                <dd>Записи и сведения приёма</dd>
              </div>
              <div>
                <dt>Материалы</dt>
                <dd>Справки, снимки и вложения</dd>
              </div>
              <div>
                <dt>История</dt>
                <dd>Документы завершённого приёма</dd>
              </div>
            </dl>
            <span className="preview-caption">
              Каждая запись связана со своим пациентом.
            </span>
          </div>
        </section>
        <section
          className="landscape-process"
          id="how"
          tabIndex={-1}
          aria-labelledby="process-title"
        >
          <div className="process-landscape" aria-hidden="true">
            <img src="/visuals/encounter-hills.webp" alt="" loading="lazy" />
          </div>
          <div className="process-shade" aria-hidden="true" />
          {wordmark()}
          <div className="process-heading">
            <span className="product-kicker">КАК УСТРОЕН ПРИЁМ</span>
            <h2 id="process-title">
              От разговора
              <br />
              <em>к документу.</em>
            </h2>
            <p>
              «Приём» объединяет записи врача, сведения о пациенте и подготовку
              документов в одном рабочем пространстве.
            </p>
            <a className="product-link" href="/app#encounters" onClick={open}>
              Перейти к приёмам <ArrowUpRight size={20} />
            </a>
          </div>
          <div className="process-steps">
            <article>
              <span>Пациент</span>
              <h3>Начать приём.</h3>
              <p>
                Откройте карточку, внесите записи разговора и прикрепите справки
                или снимки.
              </p>
            </article>
            <article>
              <span>Сведения</span>
              <h3>Собрать картину.</h3>
              <p>
                Уточните жалобы и другие поля. Источники и материалы остаются
                рядом с записью.
              </p>
            </article>
            <article>
              <span>Результат</span>
              <h3>Сохранить работу.</h3>
              <p>
                Подготовьте документ и завершите приём. Его история доступна в
                карточке пациента.
              </p>
            </article>
          </div>
        </section>
        <section
          className="order-scene"
          id="documents-slide"
          tabIndex={-1}
          aria-labelledby="documents-title"
        >
          <img
            className="order-scene-photo"
            src="/visuals/order-priem-v1.webp"
            alt="Порядок — белые буквы среди облаков над зелёным холмом"
            loading="lazy"
            width={1672}
            height={941}
          />
          <div className="order-scene-shade" aria-hidden="true" />
          {wordmark()}
          <div className="order-scene-heading">
            <span className="product-kicker">
              ДОКУМЕНТЫ ПО СВЕДЕНИЯМ ПРИЁМА
            </span>
            <h2 id="documents-title">
              Меньше повторов. <em>Больше контроля.</em>
            </h2>
          </div>
          <div className="order-scene-details">
            <div className="order-summary">
              <p>
                Подготовьте протокол, направление или справку о посещении.
                Данные приёма помогают заполнить поля; окончательную версию
                утверждает врач.
              </p>
              <a className="product-link" href="/app#documents" onClick={open}>
                Открыть документы <ArrowUpRight size={20} />
              </a>
            </div>
            <article>
              <h3>Редактировать.</h3>
              <p>
                Измените предложенные поля, сохраните черновик или отклоните
                вариант.
              </p>
            </article>
            <article>
              <h3>Подтвердить.</h3>
              <p>
                Проверьте содержание. Подтверждённая версия сохранится в истории
                приёма.
              </p>
            </article>
            <article>
              <h3>Распечатать.</h3>
              <p>Скачайте PDF или DOCX и отправьте документ на печать.</p>
            </article>
          </div>
        </section>
        <section
          className="nature-editorial library-nature"
          id="features"
          tabIndex={-1}
          aria-labelledby="library-title"
        >
          <img
            className="nature-editorial-art"
            src="/visuals/library-clouds-v2.webp"
            alt="Бланки. Библиотека врача. Найти. Открыть. Распечатать — надпись среди облаков над горами и белыми тюльпанами"
            loading="lazy"
            width={1672}
            height={941}
          />
          <div className="nature-editorial-shade" aria-hidden="true" />
          {wordmark()}
          <h2 className="sr-only" id="library-title">
            Бланки. Найти. Открыть. Распечатать.
          </h2>
          <div className="nature-editorial-details">
            <div className="nature-editorial-intro">
              <p>
                Медицинские бланки в одном месте. Поиск по названию, номеру
                формы или назначению — без долгого просмотра папок.
              </p>
              <a className="product-link" href="/app#library" onClick={open}>
                Открыть библиотеку <ArrowUpRight size={20} />
              </a>
            </div>
            <article>
              <h3>Найти.</h3>
              <p>
                Введите «072/у» или «санаторная карта». Сохраните частые формы в
                избранное.
              </p>
            </article>
            <article>
              <h3>Открыть.</h3>
              <p>
                Посмотрите страницы PDF. Источник и редакция указаны рядом с
                бланком.
              </p>
            </article>
            <article>
              <h3>Распечатать.</h3>
              <p>
                Подготовьте нужные страницы к печати или скачайте файл для
                дальнейшей работы.
              </p>
            </article>
          </div>
        </section>
        <section
          className="nature-editorial history-nature"
          id="about"
          tabIndex={-1}
          aria-labelledby="data-title"
        >
          <img
            className="nature-editorial-art"
            src="/visuals/history-hills-v2.webp"
            alt="Работа сохраняется. Чтобы продолжить с того же места — надпись над зелёными холмами под голубым небом"
            loading="lazy"
            width={1672}
            height={941}
          />
          <div className="nature-editorial-shade" aria-hidden="true" />
          {wordmark()}
          <h2 className="sr-only" id="data-title">
            Работа сохраняется. Чтобы продолжить с того же места.
          </h2>
          <div className="nature-editorial-details">
            <div className="nature-editorial-intro">
              <p>
                Каждый приём остаётся в истории пациента вместе с записями,
                вложениями и подтверждёнными документами.
              </p>
              <a className="product-link" href="/app" onClick={open}>
                Открыть рабочее место <ArrowUpRight size={20} />
              </a>
            </div>
            <article>
              <h3>Вернуться.</h3>
              <p>
                Откройте прошлое обращение и найдите сведения, которые нужны
                сейчас.
              </p>
            </article>
            <article>
              <h3>Сохранить.</h3>
              <p>
                Скачайте резервную копию записей и вложений. Восстановите работу
                при необходимости.
              </p>
            </article>
            <article>
              <h3>Управлять.</h3>
              <p>
                Настройте доступ и оформление рабочего места в личном кабинете
                врача.
              </p>
            </article>
          </div>
        </section>
        <section
          className="sanctuary-slide"
          id="account-slide"
          tabIndex={-1}
          aria-labelledby="account-title"
        >
          {wordmark()}
          <img
            src="/visuals/doctor-sanctuary.webp"
            alt="Тихий дом на зелёном холме под освещёнными облаками"
            loading="lazy"
            width={1672}
            height={941}
          />
          <div className="sanctuary-shade" aria-hidden="true" />
          <div className="sanctuary-copy">
            <span className="product-kicker">ЛИЧНЫЙ КАБИНЕТ ВРАЧА</span>
            <h2 id="account-title">
              Своё
              <br />
              <em>пространство.</em>
            </h2>
            <p>Рабочее место, настроенное под вас.</p>
            <a className="product-link" href="/app#account" onClick={open}>
              В личный кабинет <ArrowUpRight size={20} />
            </a>
          </div>
          <dl className="sanctuary-settings">
            <div>
              <dt>Профиль</dt>
              <dd>Врач, клиника и подпись</dd>
            </div>
            <div>
              <dt>Доступ</dt>
              <dd>Пароль и второй фактор</dd>
            </div>
            <div>
              <dt>Сессии</dt>
              <dd>Отзыв и выход по бездействию</dd>
            </div>
            <div>
              <dt>Восстановление</dt>
              <dd>Одноразовые резервные коды</dd>
            </div>
            <div>
              <dt>Оформление</dt>
              <dd>Палитра, текст и плотность</dd>
            </div>
          </dl>
          <a className="scene-next" href="#choose" onClick={journey}>
            Вернуться к началу <span>↑</span>
          </a>
        </section>
      </main>
      <footer className="landing-footer">
        {wordmark("footer-wordmark")}
        <span>Время для главного · 2026</span>
        <a className="text-button" href="/app" onClick={open}>
          В рабочее место
          <ArrowRight size={15} />
        </a>
      </footer>
      <LegalNotice />
    </div>
  );
}
