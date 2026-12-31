const tabs=document.querySelectorAll('nav button'), search=document.querySelector('input')
let group='all'
function filter() {
  document.querySelector('#projects').hidden=group==='pool'
  document.querySelector('#pool').hidden=group!=='pool'
  let count=0
  for(const item of document.querySelectorAll('[data-search]')) {
    const selected=item.dataset.group ? group==='all' || group===item.dataset.group : group==='pool'
    item.hidden=!selected || !item.dataset.search.toLowerCase().includes(search.value.trim().toLowerCase())
    if(!item.hidden) count++
  }
  document.querySelector('#empty').hidden=count>0
}
for(const tab of tabs) tab.onclick=()=>{
  group=tab.dataset.tab
  for(const other of tabs) other.setAttribute('aria-pressed',String(tab===other))
  filter()
}
search.addEventListener('input',filter)
for(const button of document.querySelectorAll('.cmd button')) button.onclick=async()=>{
  const code=button.previousElementSibling
  try {await navigator.clipboard.writeText(code.textContent)} catch {
    const range=document.createRange(); range.selectNodeContents(code)
    getSelection().removeAllRanges();getSelection().addRange(range)
    if(!document.execCommand('copy')) return
  }
  button.classList.add('done'); button.title='已复制'
  setTimeout(()=>{button.classList.remove('done');button.title='复制命令'},1500)
}
filter()
