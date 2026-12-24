import {createRoot} from 'react-dom/client'
import {Preview} from './PreviewApp'
const app=createRoot(document.getElementById('root')!)
function render(){const route=location.hash.slice(1);app.render(<Preview key={route==='data-exchange'?'local-cost':route} route={route}/>)}
render();window.addEventListener('hashchange',render)
