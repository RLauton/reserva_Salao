const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const path = require('path');
const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

// Conexão ao PostgreSQL
const pool = new Pool({
    user: 'postgres',
    host: 'localhost',
    database: 'dbcondominio',
    password: '@dmin',
    port: 5432,
});

pool.connect((err, client, release) => {
    if (err) {
        return console.error('Erro ao conectar ao banco:', err.stack);
    }
    console.log('Conexão com PostgreSQL (dbcondominio) estabelecida com sucesso!');
    release();
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// --- MORADORES ---

app.post('/moradores', async (req, res) => {
    const { bloco, numero_apartamento, nome, cpf, telefone, email, proprietario, ativo } = req.body;
    try {
        const existe = await pool.query(
            'SELECT * FROM moradores WHERE cpf = $1 AND bloco = $2 AND numero_apartamento = $3',
            [cpf, bloco, numero_apartamento]
        );
        if (existe.rows.length > 0) {
            return res.status(400).json({ erro: 'Este CPF já está cadastrado para este apartamento neste bloco.' });
        }
        const query = `INSERT INTO moradores (bloco, numero_apartamento, nome, cpf, telefone, email, proprietario, ativo) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`;
        await pool.query(query, [bloco, numero_apartamento, nome, cpf, telefone, email, proprietario, ativo]);
        res.status(201).json({ mensagem: 'Morador cadastrado com sucesso!' });
    } catch (err) {
        console.error('Erro ao inserir morador:', err);
        res.status(500).json({ erro: 'Erro ao salvar no banco de dados.' });
    }
});

app.get('/moradores', async (req, res) => {
    try {
        const resultado = await pool.query('SELECT * FROM moradores ORDER BY bloco ASC, numero_apartamento ASC');
        res.json(resultado.rows);
    } catch (err) {
        res.status(500).json({ erro: 'Erro ao buscar dados.' });
    }
});

app.put('/moradores/:id', async (req, res) => {
    const { id } = req.params;
    const { bloco, numero_apartamento, nome, cpf, telefone, email, proprietario, ativo } = req.body;
    try {
        await pool.query(
            `UPDATE moradores SET bloco=$1, numero_apartamento=$2, nome=$3, cpf=$4, telefone=$5, email=$6, proprietario=$7, ativo=$8 WHERE id=$9`,
            [bloco, numero_apartamento, nome, cpf, telefone, email, proprietario, ativo, id]
        );
        res.json({ mensagem: 'Atualizado com sucesso' });
    } catch (err) {
        res.status(500).json({ erro: 'Erro ao atualizar' });
    }
});

app.delete('/moradores/:id', async (req, res) => {
    const { id } = req.params;
    try {
        await pool.query('DELETE FROM moradores WHERE id = $1', [id]);
        res.json({ mensagem: 'Morador removido com sucesso!' });
    } catch (err) {
        res.status(500).json({ erro: 'Erro ao excluir morador.' });
    }
});



app.post('/salas', async (req, res) => {
    let { cod_salao, nome_salao, cap_salao, bloq_salao, mot_bloq, resp_bloq } = req.body;
    cod_salao = cod_salao.trim().toUpperCase();
    const client = await pool.connect();

    try {
        await client.query('BEGIN');
        const resSala = await client.query(
            `INSERT INTO salas (cod_salao, nome_salao, cap_salao, bloq_salao) 
             VALUES ($1, $2, $3, $4) RETURNING id`,
            [cod_salao, nome_salao, cap_salao, bloq_salao]
        );
        const idSala = resSala.rows[0].id;

        if (bloq_salao) {
            await client.query(
                `INSERT INTO bloqueio_salas (id_sala, motivo_bloqueio, responsavel_bloqueio) 
                 VALUES ($1, $2, $3)`,
                [idSala, mot_bloq, resp_bloq]
            );
        }
        await client.query('COMMIT');
        res.status(201).json({ mensagem: 'Sala cadastrada com sucesso!' });
    } catch (err) {
        await client.query('ROLLBACK');
        if (err.code === '23505') {
            return res.status(400).json({ erro: "Este Código de Salão já está em uso." });
        }
        res.status(500).json({ erro: "Erro ao processar a requisição." });
    } finally {
        client.release();
    }
});

app.get('/salas', async (req, res) => {
    try {
        const resultado = await pool.query('SELECT * FROM salas ORDER BY nome_salao ASC');
        res.json(resultado.rows);
    } catch (err) {
        res.status(500).json({ erro: 'Erro ao listar salas.' });
    }
});



app.get('/dados-reserva', async (req, res) => {
    try {
        const moradores = await pool.query(`SELECT id, nome, bloco, numero_apartamento FROM moradores WHERE ativo = true ORDER BY bloco ASC, numero_apartamento ASC`);
        const salas = await pool.query('SELECT id, nome_salao, cap_salao FROM salas WHERE bloq_salao = false ORDER BY nome_salao');
        res.json({ moradores: moradores.rows, salas: salas.rows });
    } catch (err) {
        res.status(500).json({ erro: 'Erro ao carregar dados' });
    }
});

app.post('/reservas', async (req, res) => {
    const { id_morador, id_sala, data_reserva, hora_inicio, hora_fim } = req.body;
    try {
        const conflito = await pool.query(
            `SELECT * FROM reservas 
             WHERE id_sala = $1 AND data_reserva = $2 
             AND (
                (hora_inicio <= $3 AND hora_fim > $3) OR 
                (hora_inicio < $4 AND hora_fim >= $4) OR
                ($3 <= hora_inicio AND $4 >= hora_fim)
             )`, [id_sala, data_reserva, hora_inicio, hora_fim]
        );

        if (conflito.rows.length > 0) {
            return res.status(400).json({ erro: 'Este espaço já está reservado neste horário.' });
        }

        await pool.query(
            'INSERT INTO reservas (id_morador, id_sala, data_reserva, hora_inicio, hora_fim) VALUES ($1, $2, $3, $4, $5)',
            [id_morador, id_sala, data_reserva, hora_inicio, hora_fim]
        );
        res.status(201).json({ mensagem: 'Reserva confirmada com sucesso!' });
    } catch (err) {
        res.status(500).json({ erro: 'Erro ao processar reserva.' });
    }
});

app.delete('/reservas/:id', async (req, res) => {
    const { id } = req.params;
    try {
        await pool.query('DELETE FROM reservas WHERE id = $1', [id]);
        res.json({ mensagem: 'Reserva cancelada com sucesso!' });
    } catch (err) {
        console.error('Erro ao excluir reserva:', err);
        res.status(500).json({ erro: 'Erro ao excluir reserva.' });
    }
});

// --- CALENDÁRIO (CORRIGIDO COM ID PARA EXCLUSÃO) ---

app.get('/reservas-calendario', async (req, res) => {
    try {
        const sql = `
            SELECT r.id, r.data_reserva, r.hora_inicio, r.hora_fim, m.nome as morador, s.nome_salao as espaco
            FROM reservas r
            JOIN moradores m ON r.id_morador = m.id
            JOIN salas s ON r.id_sala = s.id
            ORDER BY r.data_reserva, r.hora_inicio
        `;
        const resultado = await pool.query(sql);

        const agrupado = resultado.rows.reduce((acc, curr) => {
            const d = new Date(curr.data_reserva);
            const ano = d.getFullYear();
            const mes = String(d.getMonth() + 1).padStart(2, '0');
            const dia = String(d.getDate()).padStart(2, '0');
            const dataFormatada = `${ano}-${mes}-${dia}`;

            if (!acc[dataFormatada]) acc[dataFormatada] = [];
            
            acc[dataFormatada].push({
                id: curr.id, // ID essencial para a função excluirReserva(id)
                morador: curr.morador,
                espaco: curr.espaco,
                horario: `${curr.hora_inicio.substring(0, 5)} - ${curr.hora_fim.substring(0, 5)}`
            });
            return acc;
        }, {});

        res.json(agrupado);
    } catch (err) {
        console.error(err);
        res.status(500).json({ erro: 'Erro ao carregar calendário.' });
    }
});

// Iniciar servidor
app.listen(3000, () => {
    console.log('Servidor rodando em http://localhost:3000');
});



