const lab = document.querySelector('.lab');
const controls = lab.querySelector('.lab-tools');
const cases = controls.querySelector('select');
const panels = Array.from(lab.querySelectorAll('.trial'));
const status = lab.querySelector('[role="status"]');

function showRecording() {
  const source = controls.querySelector('input:checked').value;
  const selected = panels.find(panel => panel.dataset.case === cases.value && panel.dataset.source === source);
  if (!selected) return;
  for (const panel of panels) panel.hidden = panel !== selected;
  status.textContent = selected.querySelector('h3').textContent + '. ' + selected.querySelector('.grade').textContent;
}
controls.addEventListener('change', showRecording);
showRecording();
controls.hidden = false;
lab.classList.add('enhanced');
