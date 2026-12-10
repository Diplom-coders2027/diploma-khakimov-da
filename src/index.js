const express = require('express')
const path = require('path')
const fs = require('fs/promises')
const app = express()
const PORT = 5000

app.set('view engine', 'ejs')
app.use(express.urlencoded({extended: false}))
app.use(express.static(path.join(__dirname, 'public')))
// Делаем JSON из корневой папки data доступными браузерному builder.js.
app.use('/data', express.static(path.join(__dirname, 'data')))

app.get('/', (req,res) => {
    res.render('index')
})

function collectItems(classes) {
  const all = [];
  for (const cls of classes) {
    for (const value of Object.values(cls)) {
      if (Array.isArray(value)) {
        all.push(...value.filter(item => item && item.name));
      }
    }
  }
  return all;
}

app.get('/loadout/:item', async (req, res, next) => {
     try {
      const slug = req.params.item;                 // '/sonar-grenade' → 'sonar-grenade'

      const { light, medium, heavy } = await loadMany(['light', 'medium', 'heavy']);
      const all = collectItems([light, medium, heavy]);

      const found = all.find(g => slugify(g.name) === slug);

      if (!found) return res.status(404).send('Предмет не найден');

      res.render('itempageinfo', { name: found.name, stats: found.stats });
  } catch (err) {
    next(err);
  }
})


const slugify = (str) =>
  str
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    
app.locals.slugify = slugify

const prettify = (key) => key.replace(/[_-]+/g, ' ');
app.locals.prettify = prettify

const cache = new Map();
async function loadJson(name) {
  if (!cache.has(name)) {
    const raw = await fs.readFile(path.join(__dirname, 'data', `${name}.json`), 'utf8');
    cache.set(name, JSON.parse(raw));
  }
  return cache.get(name);
}


async function loadMany(names) {
  const values = await Promise.all(names.map(loadJson));
  return Object.fromEntries(names.map((n, i) => [n, values[i]]));
}


const page = (view, files) => async (req, res, next) => {
  try {
    res.render(view, await loadMany(files));
  } catch (err) {
    next(err);
  }
};

function groupGadgets(classes) {
  // Шаг 1: для каждого имени гаджета собираем, в каких классах он есть
  const byName = new Map();
  for (const cls of classes) {
    for (const g of cls.gadgets) {
      if (!byName.has(g.name)) {
        byName.set(g.name, { gadget: g, owners: [] });
      }
      byName.get(g.name).owners.push(cls.class);
    }
  }

  // Шаг 2: группируем по набору классов
  const groups = new Map();
  for (const { gadget, owners } of byName.values()) {
    const label = owners.length === classes.length
      ? 'All Builds'
      : owners.join(' & ');
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(gadget);
  }

  // Шаг 3: превращаем в массив объектов для шаблона
  return [...groups].map(([label, gadgets]) => ({ label, gadgets }));
}

app.get('/gadgets', async (req, res, next) => {
  try {
    const { light, medium, heavy } = await loadMany(['light', 'medium', 'heavy']);
    res.render('gadgets', { groups: groupGadgets([light, medium, heavy]) });
  } catch (err) {
    next(err);
  }
});



app.get('/weapons', page('weapons', ['heavy', 'light', 'medium']));
app.get('/specializations',   page('specializations',   ['heavy', 'light', 'medium']));




app.get('/about', (req,res) => {
    res.render('about-us')
})

app.listen(PORT, () => {
    console.log(`Server started: http://localhost:${PORT}`)
})