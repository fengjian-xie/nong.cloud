// Standalone local previews also work with browser storage disabled.
const memory=new Map<string,string>()
export const demoStorage={
 getItem(key:string){try{return localStorage.getItem(key)}catch{return memory.get(key)??null}},
 setItem(key:string,value:string){try{localStorage.setItem(key,value)}catch{memory.set(key,value)}},
 removeItem(key:string){memory.delete(key);try{localStorage.removeItem(key)}catch{/* in-memory preview */}}
}
