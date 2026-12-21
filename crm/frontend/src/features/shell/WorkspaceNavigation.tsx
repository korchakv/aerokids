import { useRef } from "react";
import { UiIcon, navigationIcon } from "../../components/UiIcon";

type Props = { items: string[]; active: string; select: (name: string) => void; logout?: () => void };

export function WorkspaceNavigation({ items, active, select, logout }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const shortcuts = ["Дашборд", "Заявки", "Учні", "Розклад"].filter(name => items.includes(name));
  const pinned = items.length <= 4 ? items : shortcuts;
  const button = (name: string, inMenu = false) => (
    <button key={name} type="button" aria-label={name} title={name}
      aria-current={active === name ? "page" : undefined}
      className={[active === name ? "active" : "", !pinned.includes(name) ? "secondaryNav" : ""].join(" ")}
      onClick={() => { if (inMenu) dialog.current?.close(); select(name); }}>
      <UiIcon name={navigationIcon(name)} /><span className="navLabel">{name}</span>
    </button>
  );
  return <>
    <nav className="appNav" aria-label="Основна навігація">
      {items.map(name => button(name))}
      <button type="button" aria-haspopup="dialog" className={"navMore" + (pinned.includes(active) ? "" : " active")}
        onClick={() => dialog.current?.showModal()}><UiIcon name="menu" /><span className="navLabel">Меню</span></button>
    </nav>
    <dialog className="navDialog" ref={dialog} aria-label="Розділи CRM"
      onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <div className="navSheet">
        <div className="navSheetHead"><h2>Розділи CRM</h2>
          <button type="button" aria-label="Закрити меню" onClick={() => dialog.current?.close()}><UiIcon name="x" /></button>
        </div>
        <div className="navSheetGrid">{items.map(name => button(name, true))}</div>
        {logout && <button type="button" className="navSignOut" onClick={() => { dialog.current?.close(); logout(); }}>
          <UiIcon name="logout" />Вийти
        </button>}
      </div>
    </dialog>
  </>;
}
