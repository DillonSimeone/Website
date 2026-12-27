const paths = [
  ['Into the forest','Through the leaves','Above the moss','Into the pool','Still water'],
  ['Into the room','Past the sill','Over the desk','Onto the wood','Lamplight'],
  ['Into the light','Catch the sun','Turn in the rain','Settle on leaves','Afterglow']
]
const stories = [
  [
    'When the window broke, a little piece of it took my father’s reading lamp into the woods.',
    'I watched the amber light turn over and over between the wet leaves.',
    'For a moment it hung above the moss. I remembered how he used to leave it on for me.',
    'Now there’s a light at the bottom of the pool. I can find my way home from here.'
  ],
  [
    'The last thing my father wrote was a question. He left the notebook open on his desk.',
    '“What colour is the wood in summer rain?” A sliver of the forest slipped over the sill.',
    'It turned above the empty page. Green, then silver, then the deep brown of wet bark.',
    'The glass came to rest beside his pen. For the first time in years, I picked it up.'
  ],
  [
    'My father taught me to send signals with a pocket mirror. Two quick flashes meant hello.',
    'A shard caught the afternoon sun. One bright wink crossed the clearing.',
    'I held my breath as the glass turned. There it was again. Hello.',
    'The shard lay still among the leaves. Across the clearing, two drops of rain flashed back.'
  ]
]
const page=document.querySelector('section')
const still=matchMedia('(prefers-reduced-motion: reduce)')
let turn
const scene = crackedRenderer(document.querySelector('canvas'))
const nav = document.querySelector('nav')
let route = 0, level = 0

function show(next, index = route, keyboard = false) {
  const direction=next<level ? -1 : 1
  level = next
  route = index
  scene.go(route, level)
  document.body.classList.toggle('reading',!!level)
  document.querySelector('small').textContent = level ? paths[route][0] + '  ·  Page ' + level + ' of 4' : 'Choose a fracture'
  document.querySelector('p').textContent=level ? stories[route][level-1] : ''
  turn?.cancel()
  if(level && !still.matches){
    turn=page.animate([
      {opacity:0,translate:direction*20+'px 0',rotate:'y '+direction*20+'deg'},
      {opacity:1,translate:'0px 0',rotate:'y 0deg'}
    ],{duration:460,easing:'ease-out'})
  }
  document.querySelector('h1').textContent = level ? (level === 4 ? paths[route][4] : ["","Suspended","In flight","Last turn"][level]) : 'Cracked Window'
  nav.replaceChildren()
  function add(label, target, i, back = false) {
    const button = document.createElement('button')
    button.textContent = label
    if (back) button.className = 'back'
    if (!level) {
      button.onpointerenter = button.onfocus = () => scene.preview(i)
      button.onpointerleave = button.onblur = () => scene.preview(-1)
    }
    button.onclick = event => show(target, i, !event.detail)
    nav.append(button)
  }
  if (!level) paths.forEach(([name],i) => add(name,1,i))
  else {
    add(level === 4 ? 'Restore window' : paths[route][level], (level+1)%5, route)
    if(level<4) nav.firstChild.setAttribute('aria-label',paths[route][level]+' — Next page')
    add('Back',level-1,route,true)
  }
  if (keyboard) nav.children[level ? 0 : route].focus()
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && level) show(level-1,route,true)
  const step = {ArrowUp:-1,ArrowLeft:-1,ArrowRight:1,ArrowDown:1}[event.key]
  if (!step) return
  event.preventDefault()
  const items = [...nav.children]
  const at = items.indexOf(document.activeElement)
  items[at < 0 ? 0 : (at+step+items.length)%items.length].focus()
})
show(0)

