const status = document.querySelector('#status');
const poems = document.querySelector('#poems');
const reload = document.querySelector('#reload');

async function loadPoems() {
  reload.disabled = true;
  status.textContent = 'Loading poems…';
  try {
    const response = await fetch('/api/poems');
    if (!response.ok) throw new Error('Unable to load poems. Please try again.');
    const data = await response.json();
    const cards = data.poems.map((poem) => {
      const card = document.querySelector('#poem-template').content.cloneNode(true);
      card.querySelector('h2').textContent = poem.title;
      card.querySelector('.author').textContent = poem.author;
      card.querySelector('.body').textContent = poem.body;
      return card;
    });
    poems.replaceChildren(...cards);
    status.textContent = cards.length ? '' : 'No poems yet.';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    reload.disabled = false;
  }
}

reload.addEventListener('click', loadPoems);
loadPoems();
