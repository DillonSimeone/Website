const deckReader = document.querySelector('#reader')
const chapters = poses.map(({content}) => {
    const chapter = document.createElement('section')
    deckReader.append(chapter)
    function add(tag, text, url) {
        const el = document.createElement(tag)
        el.textContent = text
        if (url) el.href = url
        chapter.append(el)
    }
    add('h2', content.title)
    for (const item of content.items) {
        add('h3', item.label)
        add('p', item.details)
    }
    for (const link of content.footerLinks || []) add('a', link.label, link.url)
    return chapter
})

function openReader() {
    deckReader.showModal()
    deckReader.scrollTop = chapters[window.targetPoseIndex ?? 0].offsetTop - 60
}
document.querySelector('#read').onclick = openReader
if (matchMedia('(prefers-reduced-motion: reduce)').matches) openReader()
