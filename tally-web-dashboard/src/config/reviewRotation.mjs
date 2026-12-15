function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
}

// One round per topic before revisiting it. Store only numeric positions.
export function pickReviews(reviews, storage) {
    const key = 'syncora.review-deck.v1';
    let queue, last = [];
    try {
        const saved = JSON.parse(storage?.getItem(key) || '{}');
        const valid = a => Array.isArray(a) && new Set(a).size === a.length &&
            a.every(i => Number.isInteger(i) && i >= 0 && i < reviews.length);
        if (valid(saved.queue) && saved.queue.length % 4 === 0) queue = saved.queue;
        if (valid(saved.last) && saved.last.length === 4) last = saved.last;
    } catch { /* storage can be disabled */ }
    if (!queue?.length) {
        const topics = new Map();
        reviews.forEach(({label}, i) => {
            if (!topics.has(label)) topics.set(label, []);
            topics.get(label).push(i);
        });
        const groups = shuffle([...topics.values()]);
        for (const group of groups) {
            shuffle(group);
            // Avoid repeating the previous visit at a cycle boundary.
            group.sort((a,b) => Number(last.includes(a)) - Number(last.includes(b)));
        }
        queue = [];
        while (queue.length < reviews.length) {
            for (const group of groups) if (group.length) queue.push(group.shift());
        }
    }
    const chosen = queue.splice(0,4);
    try { storage?.setItem(key, JSON.stringify({queue,last:chosen})); } catch { /* private mode */ }
    return chosen.map(i => reviews[i]);
}
