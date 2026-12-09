const progress = document.querySelector('progress');

function updateProgress() {
  const distance = document.documentElement.scrollHeight - innerHeight;
  progress.value = distance > 0 ? Math.min(1, scrollY / distance) : 1;
}

const tabSelections = new Map();
for (const group of document.querySelectorAll('[data-tabs]')) {
  const panels = [...group.children];
  if (panels.length < 2) continue;

  const tablist = document.createElement('div');
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', group.dataset.tabs);
  group.before(tablist);

  function select(index, focus = false) {
    panels.forEach((panel, position) => {
      const isSelected = position === index;
      const tab = tablist.children[position];
      panel.hidden = !isSelected;
      tab.tabIndex = isSelected ? 0 : -1;
      tab.setAttribute('aria-selected', String(isSelected));
      if (isSelected && focus) tab.focus();
    });
    updateProgress();
  }

  panels.forEach((panel, index) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.id = panel.id + '-tab';
    tab.textContent = panel.querySelector('h3').textContent;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    panel.tabIndex = 0;
    tab.addEventListener('click', () => select(index));
    tab.addEventListener('keydown', event => {
      const last = panels.length - 1;
      const destinations = { ArrowLeft: index === 0 ? last : index - 1,
        ArrowRight: index === last ? 0 : index + 1, Home: 0, End: last };
      if (!Object.hasOwn(destinations, event.key)) return;
      event.preventDefault();
      select(destinations[event.key], true);
    });
    tablist.append(tab);
    tabSelections.set(panel.id, () => select(index));
  });
  select(0);
}

function followHash(hash = location.hash) {
  const id = hash.slice(1);
  if (!tabSelections.has(id)) return;
  tabSelections.get(id)();
  document.getElementById(id).scrollIntoView();
}

for (const link of document.querySelectorAll('.kpis a')) {
  link.addEventListener('click', () => followHash(link.hash));
}
addEventListener('hashchange', () => followHash());
addEventListener('scroll', updateProgress, { passive: true });
addEventListener('resize', updateProgress);
document.addEventListener('toggle', updateProgress, true);
followHash();
updateProgress();
