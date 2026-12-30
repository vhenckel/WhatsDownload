<h1 align="center">
    <img alt="WhatsDownload" title="#WhatsDownload" src="https://vitor.henckel.com.br/img/whatsdownload/WhatsDownload_screen.png" />
</h1>

# 💻 WhatsDownload

---
## The Google Chrome extension for downloading contacts in your WhatsApp groups

[Extension Link](https://chrome.google.com/webstore/detail/whatsdownload/cocccccdblgmgoigiopheenlfndcckcj)

---

## Desenvolvimento

A integração com o WhatsApp Web usa [`@wppconnect/wa-js`](https://github.com/wppconnect-team/wa-js). O bundle gerado fica em `wa.js` (commitado, para carregar a extensão unpacked sem npm).

```sh
npm install
npm run update:wajs
npm run package
```

- `npm install` instala a dependência e copia o bundle para `wa.js`.
- `npm run update:wajs` atualiza `@wppconnect/wa-js` e regenera `wa.js`.
- `npm run package` copia o wa-js e gera o ZIP da loja em `dist-zip/wadownload.zip`.

---

## 🦸 Autor

<a href="https://vitor.henckel.com.br" target="_blank">
 <img style="border-radius: 50%;" src="https://vitor.henckel.com.br/img/eu.jpg" width="100px;" alt=""/>
 <br />
 <sub><b>Vitor Henckel</b></sub></a> <a href="https://vitor.henckel.com.br" title="Vitor Henckel">🚀</a>
 <br />

[![Twitter Badge](https://img.shields.io/badge/-@Vitor_Henckel-1ca0f1?style=flat-square&labelColor=1ca0f1&logo=twitter&logoColor=white&link=https://twitter.com/Vitor_Henckel)](https://twitter.com/Vitor_Henckel) [![Linkedin Badge](https://img.shields.io/badge/-Vitor_Henckel-blue?style=flat-square&logo=Linkedin&logoColor=white&link=https://www.linkedin.com/in/vitorhenckel/)](https://www.linkedin.com/in/vitorhenckel/) 


---

## 📝 Licença

This project is licensed under the terms of the MIT license.

Feito com  🧠  & ❤️  por Vitor Henckel 

👋🏽 [Entre em contato!](https://www.linkedin.com/in/vitorhenckel/)

---
