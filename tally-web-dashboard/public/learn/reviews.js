const input = document.querySelector('#review-query')
const topic = document.querySelector('#review-topic')
const cards = [...document.querySelectorAll('[data-review]')]
const count = document.querySelector('#review-count')
function filter() {
    const terms = input.value.toLowerCase().trim().split(/\s+/)
    let matches = 0
    for (const card of cards) {
        const text = card.textContent.toLowerCase()
        card.hidden = !!(topic.value && card.dataset.review !== topic.value) || !terms.every(t => text.includes(t))
        if (!card.hidden) matches++
    }
    count.textContent = matches ? matches + ' of ' + cards.length + ' reviews' : 'No matches. Try a shorter search or clear the filters.'
}
input.addEventListener('input', filter)
topic.addEventListener('change', filter)
document.querySelector('#review-clear').onclick = () => {
    input.value = topic.value = ''
    filter()
    input.focus()
}
filter()
