import { UiIcon } from "../../components/UiIcon";
type SettingsViewProps = {
  organizationName: string;
  organizationTimezone: string;
  organizationCurrency: string;
  organizationLocale: string;
  organizationSaving: boolean;
  onOrganizationName: (value: string) => void;
  onOrganizationTimezone: (value: string) => void;
  onOrganizationCurrency: (value: string) => void;
  onOrganizationLocale: (value: string) => void;
  onSaveOrganization: () => void;
  theme: "light" | "dark";
  onTheme: (theme: "light" | "dark") => void;
  uiScale: number;
  canScaleDown: boolean;
  canScaleUp: boolean;
  onScaleDown: () => void;
  onScaleUp: () => void;
  organizationSlug: string;
  roleName: string;
  exportLoading: boolean;
  onExportExcel: () => void;
};

export function SettingsView({
  organizationName,
  organizationTimezone,
  organizationCurrency,
  organizationLocale,
  organizationSaving,
  onOrganizationName,
  onOrganizationTimezone,
  onOrganizationCurrency,
  onOrganizationLocale,
  onSaveOrganization,
  theme,
  onTheme,
  uiScale,
  canScaleDown,
  canScaleUp,
  onScaleDown,
  onScaleUp,
  organizationSlug,
  roleName,
  exportLoading,
  onExportExcel,
}: SettingsViewProps) {
  return <section className="settingsLayout">
    <div className="settingsPrimaryColumn">
      <article className="panel settingsPanel">
        <div className="panelHead"><div><h2>Основні налаштування</h2></div></div>

        <label>Назва організації<input value={organizationName} onChange={(event) => onOrganizationName(event.target.value)} /></label>
        <div className="formTwo">
          <label>Часовий пояс<input value={organizationTimezone} onChange={(event) => onOrganizationTimezone(event.target.value)} placeholder="Europe/Kyiv" /></label>
          <label>Валюта<input value={organizationCurrency} maxLength={3} onChange={(event) => onOrganizationCurrency(event.target.value.toUpperCase())} placeholder="UAH" /></label>
        </div>
        <label>Формат дат і чисел<input value={organizationLocale} onChange={(event) => onOrganizationLocale(event.target.value)} placeholder="uk-UA" /></label>
        <button className="primary" disabled={organizationSaving || !organizationName.trim()} onClick={onSaveOrganization}>{organizationSaving ? "Зберігаємо…" : "Зберегти налаштування"}</button>
      </article>

      <article className="panel settingsPanel">
        <div className="panelHead"><div><h2>Експорт бази учнів</h2></div></div>
        <p className="settingsIntro">Завантажте повну базу CRM у форматі Excel: учні, потенційні клієнти, контакти батьків, групи та розклад, коментарі, історія пробних занять, абонементи й оплати.</p>
        <button className="search" type="button" disabled={exportLoading} onClick={onExportExcel}>{exportLoading ? "Готуємо Excel…" : <><UiIcon name="download" size={16} /> Завантажити Excel</>}</button>
      </article>

      <article className="panel settingsPanel appearanceSettings">
        <div className="panelHead"><div><h2>Вигляд інтерфейсу</h2></div></div>
        <p className="settingsIntro">Тема й масштаб зберігаються в цьому браузері.</p>
        <div className="appearanceSettingRow">
          <div><b>Тема</b></div>
          <div className="appearanceThemeSwitch" role="group" aria-label="Тема інтерфейсу">
            <button type="button" aria-pressed={theme === "light"} className={theme === "light" ? "active" : ""} onClick={() => onTheme("light")}>Світла</button>
            <button type="button" aria-pressed={theme === "dark"} className={theme === "dark" ? "active" : ""} onClick={() => onTheme("dark")}>Темна</button>
          </div>
        </div>
        <div className="appearanceSettingRow">
          <div><b>Масштаб</b><small>Пропорційно збільшує текст, кнопки, поля та відступи</small></div>
          <div className="uiScaleControl settingsScaleControl" aria-label="Масштаб інтерфейсу">
            <button type="button" aria-label="Зменшити масштаб" title="Зменшити" disabled={!canScaleDown} onClick={onScaleDown}><UiIcon name="minus" /></button>
            <span><b>{Math.round(uiScale * 100)}%</b></span>
            <button type="button" aria-label="Збільшити масштаб" title="Збільшити" disabled={!canScaleUp} onClick={onScaleUp}><UiIcon name="plus" /></button>
          </div>
        </div>
      </article>
    </div>
    <aside className="panel settingsHelp">
      <h2>Відомості про організацію</h2>
      <p>Часовий пояс використовується для дат і розкладу, валюта — для фінансів, локаль — для форматування чисел та дат.</p>
      <div className="summaryMetric"><span>Код організації</span><strong>{organizationSlug || "—"}</strong></div>
      <div className="summaryMetric"><span>Ваша роль</span><strong>{roleName}</strong></div>
    </aside>
  </section>;
}
