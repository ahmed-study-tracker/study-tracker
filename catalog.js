// Catalog copied from the existing study page (prices are the current, 3x values).
const PRICE_FACTOR = 3;
const tee = (id, name, price, color, design, accent) => ({ id, name, price, slot: 'top', color, design, accent });
const baseClothes = [
    tee('tee_white', 'تيشيرت أبيض', 30, '#ffffff'),
    tee('tee_black', 'تيشيرت أسود', 30, '#2b2527'),
    tee('tee_red', 'تيشيرت أحمر', 35, '#d9434e'),
    tee('tee_navy', 'تيشيرت كحلي', 35, '#2f4a7a'),
    tee('tee_green', 'تيشيرت أخضر', 35, '#4c8a5b'),
    tee('tee_yellow', 'تيشيرت أصفر', 35, '#e8c34a'),
    tee('tee_pink', 'تيشيرت وردي', 35, '#ee9db8'),
    tee('tee_orange', 'تيشيرت برتقالي', 35, '#ee8a3c'),
    tee('tee_stripes', 'تيشيرت مخطط', 60, '#ffffff', 'stripes', '#2f4a7a'),
    tee('tee_stripes_red', 'تيشيرت مخطط أحمر', 60, '#ffffff', 'stripes', '#d9434e'),
    tee('tee_star', 'تيشيرت نجمة', 70, '#2f4a7a', 'star', '#f4d35e'),
    tee('tee_heart', 'تيشيرت قلب', 70, '#ffffff', 'heart', '#d9434e'),
    tee('tee_cross', 'تيشيرت صيدلة', 80, '#ffffff', 'cross', '#4c8a5b'),
    tee('tee_pocket', 'تيشيرت بجيب', 50, '#9bb7a8', 'pocket', '#6f8f80'),
    tee('jersey', 'تيشيرت منتخب', 90, '#d9434e', 'jersey', '#ffffff'),
    tee('hoodie', 'هودي رمادي', 120, '#8c8c92', 'hoodie', '#6f6f75'),
    tee('hoodie_teal', 'هودي تركواز', 130, '#73a89a', 'hoodie', '#558577'),
    tee('coat', 'بالطو أبيض', 150, '#ffffff', 'coat', '#585254'),
    { id: 'jeans', name: 'جينز', price: 60, slot: 'bottom', color: '#3b5b8c' },
    { id: 'pants_black', name: 'بنطلون أسود', price: 60, slot: 'bottom', color: '#251f21' },
    { id: 'joggers', name: 'جوجرز رمادي', price: 70, slot: 'bottom', color: '#8a8a90' },
    { id: 'shorts', name: 'شورت كاكي', price: 50, slot: 'bottom', color: '#c2a878', design: 'short' },
    { id: 'shorts_red', name: 'شورت أحمر', price: 50, slot: 'bottom', color: '#d9434e', design: 'short' },
    { id: 'cap', name: 'كاب أزرق', price: 40, slot: 'head', color: '#7d93b8', design: 'cap' },
    { id: 'cap_red', name: 'كاب أحمر', price: 40, slot: 'head', color: '#d9434e', design: 'cap' },
    { id: 'cap_black', name: 'كاب أسود', price: 45, slot: 'head', color: '#2b2527', design: 'cap' },
    { id: 'beanie', name: 'طاقية برتقالي', price: 45, slot: 'head', color: '#ee8a3c', design: 'beanie' },
    { id: 'beanie_green', name: 'طاقية خضرا', price: 45, slot: 'head', color: '#4c8a5b', design: 'beanie' },
    { id: 'glasses', name: 'نضارة طبية', price: 50, slot: 'face', design: 'glasses' },
    { id: 'sunglasses', name: 'نضارة شمس', price: 60, slot: 'face', design: 'sun' },
    { id: 'shoes', name: 'كوتشي أحمر', price: 60, slot: 'feet', color: '#d9434e' },
    { id: 'shoes_white', name: 'كوتشي أبيض', price: 60, slot: 'feet', color: '#ffffff' },
    { id: 'shoes_black', name: 'كوتشي أسود', price: 70, slot: 'feet', color: '#2b2527' },
    { id: 'steth', name: 'سماعة طبية', price: 120, slot: 'neck' },
];
export const clothes = baseClothes.map(c => ({ ...c, price: c.price * PRICE_FACTOR }));
const baseItems = [
    { id: 'bed', name: 'سرير', price: 120 },
    { id: 'pillow', name: 'مخدة', price: 30 },
    { id: 'rug', name: 'سجادة', price: 90 },
    { id: 'desk', name: 'مكتب', price: 150 },
    { id: 'lamp', name: 'أباجورة', price: 60 },
    { id: 'closet', name: 'دولاب', price: 200 },
    { id: 'shelf', name: 'رف كتب', price: 110 },
    { id: 'plant', name: 'نبتة', price: 40 },
    { id: 'curtain', name: 'ستارة', price: 80 },
    { id: 'pc', name: 'لابتوب', price: 300 },
];
export const furniture = baseItems.map(i => ({ ...i, price: i.price * PRICE_FACTOR }));
export const foods = [
    { id: 'bread', name: '🍞 عيش وجبنة', price: 10 },
    { id: 'juice', name: '🧃 عصير', price: 12 },
    { id: 'foul', name: '🫘 فول', price: 15 },
    { id: 'falafel', name: '🧆 طعمية', price: 15 },
    { id: 'fruit', name: '🍎 فاكهة', price: 18 },
    { id: 'eggs', name: '🍳 بيض', price: 20 },
    { id: 'sweet', name: '🍰 حلو', price: 22 },
    { id: 'soup', name: '🍲 شوربة', price: 25 },
    { id: 'molokhia', name: '🥬 ملوخية', price: 28 },
    { id: 'koshary', name: '🍛 كشري', price: 30 },
    { id: 'chicken', name: '🍗 فراخ', price: 45 },
    { id: 'fish', name: '🐟 سمك', price: 50 },
    { id: 'pizza', name: '🍕 بيتزا', price: 55 },
    { id: 'meat', name: '🥩 لحمة', price: 60 },
];
export const slots = [
    { value: 'top', label: 'تيشيرتات' },
    { value: 'bottom', label: 'بناطيل' },
    { value: 'head', label: 'كابات' },
    { value: 'face', label: 'نضارات' },
    { value: 'feet', label: 'كوتشيات' },
    { value: 'neck', label: 'إكسسوار' },
];
export const lookOptions = {
    skin: [{ value: 'light', label: 'فاتح', hex: '#f6d6bd' }, { value: 'wheat', label: 'قمحي', hex: '#f2c9a5' }, { value: 'tan', label: 'خمري', hex: '#d9a77c' }, { value: 'brown', label: 'أسمر', hex: '#b57a52' }, { value: 'dark', label: 'غامق', hex: '#7a4a2e' }],
    hairStyle: [{ value: 'short', label: 'قصير' }, { value: 'buzz', label: 'ماكينة' }, { value: 'spiky', label: 'واقف' }, { value: 'curly', label: 'مجعد' }, { value: 'long', label: 'طويل' }, { value: 'bald', label: 'أصلع' }],
    hairColor: [{ value: 'black', label: 'أسود', hex: '#251f21' }, { value: 'darkbrown', label: 'بني غامق', hex: '#4a3023' }, { value: 'brown', label: 'بني', hex: '#7a5232' }, { value: 'blond', label: 'أشقر', hex: '#d8b45a' }, { value: 'ginger', label: 'أحمر', hex: '#b5532a' }, { value: 'gray', label: 'رمادي', hex: '#9a9a9f' }],
    beard: [{ value: 'none', label: 'من غير' }, { value: 'stubble', label: 'خفيفة' }, { value: 'short', label: 'قصيرة' }, { value: 'full', label: 'كاملة' }],
    build: [{ value: 'slim', label: 'نحيف' }, { value: 'average', label: 'متوسط' }, { value: 'broad', label: 'عريض' }],
};
export const defaultLook = { skin: 'wheat', hairStyle: 'short', hairColor: 'black', beard: 'none', glasses: false, build: 'average' };
export const FOOD_TARGET = 90;
export const catalog = { furniture, clothes, foods, slots, lookOptions, defaultLook, FOOD_TARGET };
