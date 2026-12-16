const {chromium}=require(process.env.TEMP+'/batonshot/node_modules/playwright-core')
const fs=require('fs'),path=require('path')
;(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']})
try{
const page=await browser.newPage({viewport:{width:1440,height:810}})
page.on('pageerror',e=>console.log(e.message))
page.on('requestfailed',r=>console.log(r.url(),r.failure()))
await page.route('http://localhost:8876/**',r=>{
 const file=new URL(r.request().url()).pathname.slice(1)
 if(!/^(11-Lightbaton|00-CommonParts)\/[\w.\/-]+$/.test(file)||file.includes('..'))return r.abort()
 return r.fulfill({path:path.resolve('..',file)})
})
await page.goto('http://localhost:8876/11-Lightbaton/index.html',{timeout:60000})
await page.waitForSelector('canvas',{timeout:10000})
await page.waitForTimeout(3000)
fs.mkdirSync('capture',{recursive:true})
await page.getByText('Fit assembly',{exact:true}).click()
const rect=await page.locator('canvas').boundingBox()
await page.mouse.move(rect.x+rect.width*.55,rect.y+rect.height*.44)
await page.mouse.wheel(0,450); await page.mouse.wheel(0,450); await page.mouse.wheel(0,450); await page.mouse.down()
if(!process.argv.includes('--plate'))for(let i=0;i<72;i++){
 const k=Math.sin(Math.PI*i/71)
 if(i%3===0||i===71)await page.locator('#input-explode').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input'))},Math.round(k*3)*5)
 await page.mouse.move(rect.x+rect.width*.55+i*3,rect.y+rect.height*.44+40*k)
 await page.screenshot({path:'capture/'+String(i+1).padStart(3,'0')+'.jpg',quality:92})
}
await page.mouse.up()
const download=page.waitForEvent('download',{timeout:5000})
await page.locator('#btn-test').click()
await (await download).saveAs('LightBaton-lock-fit.stl')
}finally{await browser.close()}
})()

