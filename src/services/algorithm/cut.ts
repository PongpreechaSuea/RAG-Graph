declare module 'wordcut' {
    const init: () => void;
    const cut: (text: string) => string;
    export { init, cut };
}

const wordcut = require('wordcut');
wordcut.init();

function tokenizeThaiWithSpace(text: string): string {
    return wordcut.cut(text).replace(/\|/g, ' ');
}

const text = 'CT32008001, บางปะหัน, บางปะหัน, พระนครศรีอยุธยา, ตำบลบางปะหัน, อำเภอบางปะหัน, จังหวัดพระนครศรีอยุธยา, 1100, 13220, C, จัดส่ง( ทุกวัน )';
const result = tokenizeThaiWithSpace(text);
console.log(result);