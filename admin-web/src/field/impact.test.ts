import {expect,it} from 'vitest'
import {estimate,empty} from './pilotCost'
it('空白、负值和无效样本不能算节约',()=>{
 for(const values of [empty(),empty().fill('0'),['2.5',...empty().slice(1).fill('1')],['1','-1',...empty().slice(2).fill('0')]])expect(estimate(values,'30')).toBeUndefined()
})
it('按次摊销真实投入，包含家庭和物流时间',()=>{
 const a=['2','40','30','20','10','20','4','2','4','0']
 expect(estimate(a,'20')).toEqual({minutes:60,total:25,outlay:5,role:[20,15,10,5,10]})
 expect(estimate(a.map(n=>String(Number(n)*2)),'20')).toEqual(estimate(a,'20'))
 expect(estimate(a,'0')).toBeUndefined()
})
