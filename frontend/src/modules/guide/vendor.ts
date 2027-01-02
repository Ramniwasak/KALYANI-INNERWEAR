import type { Topic } from './text'

const GROUP = 'Vendor'
/** The guide in the vendor login. Nothing about the office may stand here. */
export const VENDOR: (Topic & { raw?: true })[] = [
  { id: 'orders', group: GROUP, name: 'Order ka jawab dena', about: 'Kalyani ka naya order **New orders** me aata hai.',
    steps: ['Item, qty, price aur har item ki delivery date dekhein.', 'Kar sakte hain to **Accept** dabayein. Nahi kar sakte to **Reject** dabayein aur reason likhein.', 'Kaam shuru hone par **Start process** dabayein.', 'Maal taiyar hone par **Work done** dabayein.'],
    know: ['Accept ya Reject ke baad aap use khud nahi badal sakte. Galti ho to Kalyani ko batayein.', 'Maal Kalyani pahunch jane ke baad order **Reject** nahi hota.'] },
  { id: 'dispatch', group: GROUP, name: 'Maal bhejna (Dispatch)', about: 'Jab maal bhejein tab likhein, taaki Kalyani ko pata rahe kya aa raha hai.',
    steps: ['**Start process** ke baad order me **Dispatch** dabayein.', 'Jitna abhi bhej rahe hain utni qty likhein. Poora bhejna ho to **Fill full balance**.', '**Save dispatch** dabayein. Baaki maal baad me isi tarah bhej sakte hain.'],
    know: ['**Balance** batata hai kitna bhejna baaki hai. Poora bhejne par order **Fully sent** me chala jata hai.'] },
  { id: 'prices', group: GROUP, name: 'Apna price bhejna', raw: true, about: '**Your prices** me har raw material ka apna price likhein. Price ek unit ka, GST ke bina.',
    steps: ['Technical name, naam ya colour likhkar item dhundhein.', 'Price likhein. Kisi colour ka price alag ho to **Other price for a colour** dabayein.', 'Neeche **Send to Kalyani** dabayein. Iske bina price nahi jata.'],
    states: [['waits for Kalyani', 'wait', 'Kalyani ka jawab baaki.'], ['not accepted', 'bad', 'Nahi maana. Naya price bhej sakte hain.']],
    know: ['Kalyani ke maanne ke baad naya price agle order me aata hai. Bane hue order ka price nahi badalta.'] },
  { id: 'chat', group: GROUP, name: 'Chat aur documents', about: 'Har order me **Chat** hai. Wahan seedha Kalyani se usi order ki baat karein.',
    steps: ['Order me **Chat** dabayein, message likhein aur **Enter** dabayein.', 'Invoice, challan ya photo ke liye clip dabayein, file chunein aur **Type** batayein.', 'Kisi message ka jawab dena ho to use right me khiskayein. Computer par uske kone wala arrow, phir **Reply**. Usi menu me reaction, Forward, Pin, **Edit** (15 minute tak) aur **Delete** (1 ghante tak) hain.', 'Order ke **Documents** me aapke aur Kalyani ke bheje hue document milte hain.'],
    know: ['Chat me likhne se order ki qty, price ya date nahi badalti.', 'Naya order ya rate ka jawab aaye to neeche chhota message dikhta hai aur list apne aap badalti hai.', 'Order poora hone par chat sirf padh sakte hain, aur kuch din baad delete hoti hai. Tarikh chat me likhi hoti hai. Invoice jaise documents rehte hain.', 'PDF, Excel, Word (.docx) aur photo, 10 MB tak.', 'Chat list me upar gol photo dabakar apni company ki photo lagayein.'] },
  { id: 'login', group: GROUP, name: 'Login aur password', about: 'User name aapka mobile number hai. Password ke baad Gmail par 6 number ka OTP aata hai.',
    steps: ['OTP 10 minute chalta hai. Na mile to Spam dekhein, phir **Send a new OTP** dabayein.', 'Password badalne ke liye **My details**, phir **Change password**.'],
    know: ['Password bhool gaye to Kalyani se naya mangein.', 'Password aur OTP kisi ko na batayein.', 'Apni details galat hon to Kalyani ko batayein.'] },
]
