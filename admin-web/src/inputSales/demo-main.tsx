import {DemoArrival} from './DemoArrival'
import {createRoot} from 'react-dom/client'
import {SalesDesk} from './SalesDesk'
import {StorePhone} from './Phone'
import {Survey} from './Survey'
import {demoStore} from './demo'
import './preview.css'
const store=demoStore(),target=createRoot(document.getElementById('root')!)
function show(){
  if(location.hash==='#tap'){
    // One pending sample receipt to show the system-link arrival without a real credential.
    target.render(<DemoArrival/>)
    return
  }
  target.render((location.hash==='#phone'||!location.hash&&location.pathname.includes('手机'))?<StorePhone store={store} back={()=>{location.hash='desk'}}/>:location.hash==='#survey'?<Survey demo identity="sample" center={false} back={()=>{location.hash=''}}/>:<SalesDesk store={store}/>)
}
show();window.addEventListener('hashchange',show)
